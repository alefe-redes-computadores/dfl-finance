/**
 * Registro semântico central — DFL Finance GOLD (FIN-C123 / FIN-C124 / FIN-C125).
 *
 * Princípio: a cor pertence ao significado, não à página.
 * Tokens escuros refletem o tema grafite canônico; tokens claros garantem
 * contraste acessível no tema marfim, preservando a identidade oficial R06.
 */

export type SemanticRole =
  | 'certim'
  | 'income'
  | 'confirm'
  | 'expense'
  | 'critical'
  | 'company'
  | 'personal'
  | 'transfer'
  | 'document'
  | 'account'
  | 'conciliation'
  | 'card'
  | 'financing'
  | 'planning'
  | 'receivable'
  | 'debt'
  | 'tag'
  | 'attention'
  | 'neutral'

export interface SemanticTokenPair {
  readonly dark: string
  readonly light: string
  readonly label: string
}

export const SURFACE_TOKENS = {
  dark: {
    canvas: '#0E151B',
    surface: '#131C24',
    elevated: '#1A252F',
    border: 'rgba(255, 255, 255, 0.09)',
    textPrimary: '#F3F5F7',
    textSecondary: '#9DB4CA',
  },
  light: {
    canvas: '#F7F6F2',
    surface: '#FFFFFF',
    elevated: '#EFECE5',
    border: 'rgba(15, 23, 42, 0.08)',
    textPrimary: '#111827',
    textSecondary: '#4B5563',
  },
} as const

export const SEMANTIC_COLORS: Record<SemanticRole, SemanticTokenPair> = {
  certim: { dark: '#50C9A0', light: '#0F766E', label: 'Certim' },
  income: { dark: '#50C9A0', light: '#047857', label: 'Receitas' },
  confirm: { dark: '#50C9A0', light: '#0F766E', label: 'Confirmação' },
  expense: { dark: '#F08087', light: '#DC2626', label: 'Despesas' },
  critical: { dark: '#F08087', light: '#DC2626', label: 'Estados críticos' },
  company: { dark: '#E9B65F', light: '#B45309', label: 'Empresa e gestão comercial' },
  personal: { dark: '#79B4F8', light: '#1D4ED8', label: 'Pessoal' },
  transfer: { dark: '#79B6D8', light: '#0369A1', label: 'Transferências' },
  document: { dark: '#79B6D8', light: '#0369A1', label: 'Documentos' },
  account: { dark: '#65C9C2', light: '#0F766E', label: 'Contas' },
  conciliation: { dark: '#65C9C2', light: '#0F766E', label: 'Conciliação' },
  card: { dark: '#8D9EE8', light: '#4338CA', label: 'Cartões' },
  financing: { dark: '#8D9EE8', light: '#4338CA', label: 'Financiamentos' },
  planning: { dark: '#B29AEB', light: '#6D28D9', label: 'Planejamento e organização' },
  receivable: { dark: '#E99470', light: '#C2410C', label: 'Valores a receber' },
  debt: { dark: '#DB91A9', light: '#BE185D', label: 'Dívidas' },
  tag: { dark: '#DB91A9', light: '#BE185D', label: 'Etiquetas' },
  attention: { dark: '#E5B76C', light: '#B45309', label: 'Atenção e vencimentos' },
  neutral: { dark: '#9DB4CA', light: '#475569', label: 'Navegação e informações neutras' },
}

export const TYPOGRAPHY_SCALE = {
  allowedWeights: [500, 600, 700] as const,
  pageTitleWeight: 600,
  financialIndicatorWeight: 600,
  sectionTitleWeight: 600,
  bodyWeight: 500,
  emphasisWeight: 700,
} as const

export const INTERACTION_TIMINGS_MS = {
  tapFeedback: 100,
  sheetOpen: 220,
  contextSwitch: 180,
  detailExpand: 200,
  invalidShake: 220,
  formClose: 180,
} as const

export function getSemanticColor(role: SemanticRole, mode: 'dark' | 'light'): string {
  return SEMANTIC_COLORS[role][mode]
}
