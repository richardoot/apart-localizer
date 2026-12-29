/**
 * Lot 35 (ADR 0053) : comparer deux descriptions et deux galeries sans rien
 * télécharger. Une description est réduite à ses suites de trois mots qui
 * portent du sens, une fois retirées les formules d'agence (honoraires,
 * Géorisques, « une visite s'impose ») que des biens différents partagent ;
 * une photo est réduite à ce que son lien identifie. Pur, sans réseau.
 */

/** En dessous de ce nombre d'empreintes, un texte est trop court pour comparer. */
export const TEXT_MIN_SHINGLES = 6

/** Mots vides : ils ne distinguent pas deux descriptions. */
const STOP_WORDS = new Set(
  (
    'a au aux avec ce ces cet cette d dans de des du elle en est et il ils ' +
    'l la le les leur lui mais n ne nos notre nous on ou par pas plus pour qu ' +
    'que qui s sa se ses si son sont sur un une vos votre vous y ainsi dont ' +
    'tres tout toute tous toutes ete etre bien appartement logement'
  ).split(' ')
)

/** Une phrase qui parle de l'agence, de la loi ou de la visite, pas du bien. */
const BOILERPLATE: readonly RegExp[] = [
  /honoraires|frais d agence|bareme|hors frais|charge (?:de l )?acquereur|charge (?:du )?vendeur/,
  /georisques|risques auxquels|etat des risques/,
  /contactez|contacter|appelez|n hesitez pas|renseignements|joignable|pour (?:plus d|toute) information/,
  /visite (?:virtuelle|s impose|sans tarder|rapidement)|a visiter|venez (?:decouvrir|visiter)|coup de c(?:oe|)ur|a (?:saisir|ne pas manquer)/,
  /agent commercial|rsac|rcs |carte professionnelle|garantie financiere|mandataire|immatricule|reseau national/,
  /annonce (?:redigee|proposee|publiee)|sous la responsabilite|reference (?:de l )?annonce|mandat (?:n|exclusif|numero)/,
  /depenses annuelles d energie|estimation des couts|usage standard|prix moyens? des energies/,
  /procedure en cours|pas de procedure|nombre de lots|copropriete de \d+ lots/,
  /non contractuel|document informatif|sous reserve/,
]

/** Un texte sans accents, ponctuation ni majuscules. */
export function foldSentence(value: string | null | undefined): string {
  return (value ?? '')
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .replace(/œ/gi, 'oe')
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, ' ')
    .trim()
}

/** La description sans ses formules : les phrases qui décrivent le bien, repliées. */
export function descriptiveSentences(
  description: string | null | undefined
): string[] {
  return (description ?? '')
    .split(/[.!?;](?=\s|$)|[•\n\r]/)
    .map(foldSentence)
    .filter(
      sentence =>
        sentence !== '' && !BOILERPLATE.some(pattern => pattern.test(sentence))
    )
}

/** L'empreinte d'une description : ses suites de trois mots porteurs de sens. */
export function textFingerprint(
  description: string | null | undefined
): ReadonlySet<string> {
  const shingles = new Set<string>()
  for (const sentence of descriptiveSentences(description)) {
    const words = sentence.split(' ').filter(word => !STOP_WORDS.has(word))
    for (let i = 0; i + 3 <= words.length; i += 1) {
      shingles.add(words.slice(i, i + 3).join(' '))
    }
  }
  return shingles
}

/**
 * La part de l'empreinte la plus courte retrouvée dans l'autre, de 0 à 1 (un
 * portail coupe souvent le texte) ; null si un texte est trop court.
 */
export function fingerprintSimilarity(
  a: ReadonlySet<string>,
  b: ReadonlySet<string>
): number | null {
  const [small, large] = a.size <= b.size ? [a, b] : [b, a]
  if (small.size < TEXT_MIN_SHINGLES) return null
  let shared = 0
  for (const shingle of small) if (large.has(shingle)) shared += 1
  return shared / small.size
}

/**
 * Ce qui identifie une photo dans son lien : le nom de fichier quand c'est
 * une empreinte (20 caractères hexadécimaux ou un UUID), quelle que soit la
 * taille servie ; sinon l'hôte et le chemin sans paramètres. Bien'ici recopie
 * le lien d'origine dans le sien : la même photo se reconnaît alors avec le
 * site de l'agence. Deux portails qui renomment leurs images ne se comparent
 * pas : rien n'en est déduit.
 */
export function photoIdentity(url: string): string | null {
  let parsed: URL
  try {
    parsed = new URL(url)
  } catch {
    return null
  }
  const path = parsed.pathname.toLowerCase()
  const tokens = path.match(
    /[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}|(?<![0-9a-z])[0-9a-f]{20,}(?![0-9a-z])/g
  )
  const token = tokens?.at(-1)
  if (token) return token
  const host = parsed.hostname.toLowerCase().replace(/^www\./, '')
  // « <identifiant>_<hôte>_<chemin aplati> » chez Bien'ici.
  const copied =
    host === 'file.bienici.com'
      ? /^\/photo\/[^_]+_((?:[a-z0-9-]+\.)+[a-z]{2,}_.+)$/.exec(path)?.[1]
      : undefined
  const flat = copied ?? `${host}${path}`
  return flat.replace(/[/_]+/g, '/').replace(/\/$/, '')
}

/** Le nombre de photos communes à deux galeries. */
export function sharedPhotos(
  a: readonly string[] | null | undefined,
  b: readonly string[] | null | undefined
): number {
  if (!a?.length || !b?.length) return 0
  const identities = (urls: readonly string[]) =>
    new Set(urls.map(photoIdentity).filter(id => id !== null))
  const left = identities(a)
  let shared = 0
  for (const id of identities(b)) if (left.has(id)) shared += 1
  return shared
}
