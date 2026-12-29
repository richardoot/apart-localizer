import {
  BadRequestException,
  Injectable,
  NotFoundException,
} from '@nestjs/common'
import type {
  ActivityChannel,
  OpenTasks,
  Task,
  TaskInput,
  TaskUpdate,
} from '@apart/contracts'
import { OpenTasksSchema, taskFieldForLabel } from '@apart/contracts'
import { ACTIVE_STATUSES, openTasksView, stageOfStatus } from '@apart/domain'
import { PrismaService } from '../prisma/prisma.service'
import { ActivityService } from '../activity/activity.service'
import { toTaskDto } from '../listings/listing.mapper'
import type { Member, Task as TaskRow } from '../generated/prisma'
import { assertListingOpen } from '../listings/merged-guard'

/**
 * Les tâches d'une annonce : la checklist par défaut posée à la création,
 * les tâches saisies à la main, plus tard celles nées d'un champ manquant.
 * Cocher, décocher, renommer, assigner ; supprimer n'est permis qu'aux tâches
 * saisies à la main, et jamais par le MCP.
 */
@Injectable()
export class TasksService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly activity: ActivityService
  ) {}

  async listForListing(member: Member, listingId: string): Promise<Task[]> {
    await this.ensureListing(member, listingId)
    const rows = await this.prisma.task.findMany({
      where: { listingId },
      orderBy: [{ position: 'asc' }, { createdAt: 'asc' }],
    })
    return rows.map(toTaskDto)
  }

  /**
   * Lot 23 : les tâches ouvertes de toutes les annonces suivies, par annonce
   * et par retard (`openTasksView` de `domain`), pour la vue « Toutes les
   * tâches » de l'accueil.
   */
  async openAll(member: Member, now: Date = new Date()): Promise<OpenTasks> {
    const rows = await this.prisma.listing.findMany({
      where: {
        workspaceId: member.workspaceId,
        status: { in: [...ACTIVE_STATUSES] },
        tasks: { some: { done: false } },
      },
      select: {
        id: true,
        title: true,
        status: true,
        commune: true,
        tasks: {
          where: { done: false },
          orderBy: [{ position: 'asc' }, { createdAt: 'asc' }],
        },
      },
    })
    return OpenTasksSchema.parse(
      openTasksView(
        rows.map(row => ({
          listing: {
            id: row.id,
            title: row.title,
            status: row.status,
            stage: stageOfStatus(row.status),
            commune: row.commune,
          },
          tasks: row.tasks.map(toTaskDto),
        })),
        now
      )
    )
  }

  async create(
    member: Member,
    listingId: string,
    input: TaskInput,
    channel: ActivityChannel = 'web'
  ): Promise<Task> {
    await assertListingOpen(this.prisma, member, listingId)
    await this.ensureListing(member, listingId)
    if (input.assigneeId) await this.ensureMember(member, input.assigneeId)
    const created = await this.prisma.$transaction(async tx => {
      const last = await tx.task.findFirst({
        where: { listingId },
        orderBy: { position: 'desc' },
        select: { position: true },
      })
      const task = await tx.task.create({
        data: {
          listingId,
          label: input.label,
          assigneeId: input.assigneeId,
          origin: input.origin,
          // Lot 17 : le champ donné, sinon celui du libellé s'il est connu.
          field: input.field ?? taskFieldForLabel(input.label),
          // Lot 20 : le contexte d'une tâche proposée depuis « Nos avis ».
          details: input.details,
          position: (last?.position ?? -1) + 1,
        },
      })
      await this.activity.record(
        {
          workspaceId: member.workspaceId,
          listingId,
          actorMemberId: member.id,
          channel,
          action: 'task.created',
          after: {
            taskId: task.id,
            label: task.label,
            origin: task.origin,
            assigneeId: task.assigneeId,
            ...(task.field ? { field: task.field } : {}),
            ...(task.details ? { details: task.details } : {}),
          },
        },
        tx
      )
      return task
    })
    return toTaskDto(created)
  }

  async update(
    member: Member,
    listingId: string,
    taskId: string,
    update: TaskUpdate,
    channel: ActivityChannel = 'web'
  ): Promise<Task> {
    await assertListingOpen(this.prisma, member, listingId)
    const task = await this.findTask(member, listingId, taskId)
    if (update.assigneeId) await this.ensureMember(member, update.assigneeId)
    const saved = await this.prisma.$transaction(async tx => {
      const next = await tx.task.update({
        where: { id: task.id },
        data: {
          ...(update.label !== undefined ? { label: update.label } : {}),
          ...(update.assigneeId !== undefined
            ? { assigneeId: update.assigneeId }
            : {}),
          ...(update.done !== undefined
            ? { done: update.done, doneAt: update.done ? new Date() : null }
            : {}),
        },
      })
      await this.activity.record(
        {
          workspaceId: member.workspaceId,
          listingId,
          actorMemberId: member.id,
          channel,
          action:
            update.done === true
              ? 'task.completed'
              : update.done === false
                ? 'task.reopened'
                : 'task.updated',
          before: {
            taskId: task.id,
            done: task.done,
            label: task.label,
            assigneeId: task.assigneeId,
          },
          after: { taskId: task.id, ...update },
        },
        tx
      )
      return next
    })
    return toTaskDto(saved)
  }

  /**
   * REST seulement, et seulement une tâche ajoutée par un membre (à la main,
   * ou depuis « Nos avis » au lot 20, après sa confirmation) : la checklist
   * se coche, elle ne s'efface pas.
   */
  async remove(
    member: Member,
    listingId: string,
    taskId: string,
    channel: ActivityChannel = 'web'
  ): Promise<void> {
    await assertListingOpen(this.prisma, member, listingId)
    const task = await this.findTask(member, listingId, taskId)
    if (task.origin !== 'manual' && task.origin !== 'opinion') {
      throw new BadRequestException(
        'Seules les tâches saisies à la main ou ajoutées depuis « Nos avis » peuvent être supprimées ; coche les autres.'
      )
    }
    await this.prisma.$transaction(async tx => {
      await tx.task.delete({ where: { id: task.id } })
      await this.activity.record(
        {
          workspaceId: member.workspaceId,
          listingId,
          actorMemberId: member.id,
          channel,
          action: 'task.deleted',
          before: { taskId: task.id, label: task.label, done: task.done },
        },
        tx
      )
    })
  }

  private async findTask(
    member: Member,
    listingId: string,
    taskId: string
  ): Promise<TaskRow> {
    await this.ensureListing(member, listingId)
    const task = await this.prisma.task.findFirst({
      where: { id: taskId, listingId },
    })
    if (!task) throw new NotFoundException('Tâche introuvable')
    return task
  }

  private async ensureListing(
    member: Member,
    listingId: string
  ): Promise<void> {
    const listing = await this.prisma.listing.findFirst({
      where: { id: listingId, workspaceId: member.workspaceId },
      select: { id: true },
    })
    if (!listing) throw new NotFoundException('Annonce introuvable')
  }

  private async ensureMember(
    member: Member,
    assigneeId: string
  ): Promise<void> {
    // Un membre actif seulement : ni une invitation en attente, ni un ancien membre.
    const assignee = await this.prisma.member.findFirst({
      where: {
        id: assigneeId,
        workspaceId: member.workspaceId,
        status: 'active',
      },
      select: { id: true },
    })
    if (!assignee) {
      throw new BadRequestException("Le membre assigné n'est pas dans l'espace")
    }
  }
}
