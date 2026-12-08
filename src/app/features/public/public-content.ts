export interface PublicNavigationItem {
  readonly label: string;
  readonly href: string;
}

export interface PublicFaqItem {
  readonly question: string;
  readonly answer: string;
}

/**
 * Public copy for the first release. Replace values marked "À annoncer"
 * only with information approved by the event committee.
 */
export const publicContent = {
  organizer: 'Club Informatique de l’Université Gaston Berger',
  eventContext: 'Weekend Tech du CIUGB',
  heroDescription:
    'Inscrivez-vous individuellement : le comité réunira des participants de différentes UFR pour former les équipes.',
  eventDate: '20 décembre 2026',
  registrationDeadline: '10 décembre 2026',
  venue: 'À annoncer',
  eligibility: 'Inscription individuelle',
  committeeContact: 'À annoncer',
  navigation: [
    { label: 'Le concept', href: '#concept' },
    { label: 'Le parcours', href: '#parcours' },
    { label: 'Informations', href: '#informations' },
    { label: 'Contact', href: '#contact' },
  ] satisfies readonly PublicNavigationItem[],
  pitchElements: [
    {
      title: 'Le problème',
      description: 'Quel besoin ou quelle difficulté votre projet cherche-t-il à résoudre ?',
    },
    {
      title: 'La solution',
      description: 'Expliquez l’approche que vous proposez et ce qui la rend utile.',
    },
    {
      title: 'L’équipe',
      description: 'Présentez les personnes qui portent l’idée et leurs contributions.',
    },
  ],
  steps: [
    {
      number: '1',
      title: 'Déposer une candidature',
      description: 'Renseignez vos coordonnées et votre UFR dans le formulaire.',
      note: 'Inscription jusqu’au 10 décembre 2026',
    },
    {
      number: '2',
      title: 'Former les équipes',
      description: 'Le comité contacte les participants et forme des équipes issues de différentes UFR.',
      note: 'Convocation par le CIUGB',
    },
    {
      number: '3',
      title: 'Monter sur scène',
      description: 'Les finalistes retenus présentent leur projet le jour du Pitch Battle.',
      note: '20 décembre 2026 · lieu à annoncer',
    },
  ],
  faqs: [
    {
      question: 'Comment participer ?',
      answer:
        'Inscrivez-vous individuellement en renseignant vos informations et votre UFR.',
    },
    {
      question: 'Comment les équipes sont-elles formées ?',
      answer:
        'Le comité contactera les personnes inscrites et constituera des équipes mixtes entre différentes UFR.',
    },
    {
      question: 'Quand et où aura lieu le Pitch Battle ?',
      answer: 'Le Pitch Battle aura lieu le 20 décembre 2026 ; le lieu sera annoncé par le comité. Les inscriptions sont ouvertes jusqu’au 10 décembre 2026 inclus.',
    },
    {
      question: 'Où consulter les équipes finalistes ?',
      answer:
        'Les finalistes apparaîtront sur cette plateforme après la sélection et la publication officielle par les organisateurs.',
    },
  ] satisfies readonly PublicFaqItem[],
} as const;
