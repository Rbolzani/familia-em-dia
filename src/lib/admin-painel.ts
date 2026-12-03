// Dados do Painel do negócio (/admin). Só roda no servidor, com a chave de
// serviço — quem chama é responsável por já ter conferido `fundadorLogado()`.
//
// O que entra: cadastro, assinatura e CONTAGENS de uso. O que nunca entra:
// conteúdo dos clientes (nomes de filhos, agenda, documentos do cofre).

import type Stripe from 'stripe'
import { stripe, planoDoPreco, ehPrecoLancamento } from '@/lib/stripe'
import { createAdminClient } from '@/lib/supabase/server'
import { MOTIVOS_CANCELAMENTO } from '@/lib/aviso-cancelamento-fundador'

const DIA = 86_400_000

export interface LinhaTeste {
  nome: string; email: string; celular: string | null
  fimDoTeste: string; diasRestantes: number; deixouCartao: boolean
  /** Assinou durante o teste e já cancelou: nada será cobrado. */
  cancelouAssinatura: boolean
  origem: string; filhos: number; atividades: number; ultimoAcesso: string | null
}
/** Criou a conta e ainda não cadastrou nenhum filho — ou seja, não começou a usar. */
export interface LinhaSemUso {
  nome: string | null; email: string; celular: string | null; origem: string | null
  criadoEm: string; emailConfirmado: boolean; cadastroConcluido: boolean
  fimDoTeste: string | null; ultimoAcesso: string | null; lembreteEm: string | null
}
/** Rede de apoio: entrou por convite e usa a agenda da família de outra pessoa. */
export interface LinhaRedeApoio {
  nome: string | null; email: string; celular: string | null
  /** Usuário principal (dono da família) que convidou. */
  convidadoPor: string; acesso: string
  entrouEm: string | null; ultimoAcesso: string | null
}
/** Cadastrou filho e ainda não lançou nenhuma atividade (nem lembrete). */
export interface LinhaSemAtividade {
  nome: string | null; email: string; celular: string | null
  /** Quando o primeiro filho foi cadastrado — o relógio das 72 horas começa aqui. */
  filhoEm: string; passou72h: boolean
  fimDoTeste: string | null; ultimoAcesso: string | null
}
export interface LinhaAssinante {
  nome: string; email: string; plano: string; lancamento: boolean
  periodo: 'Mensal' | 'Anual'; centavos: number
  proximaCobranca: string | null; desde: string; cancelaNoFim: boolean
  /** Contratada no teste grátis: cartão salvo, nada cobrado ainda. `proximaCobranca` é a primeira. */
  aguardandoPrimeiraCobranca: boolean
  /** De onde assinou: tela Planos do app, botão do WhatsApp ou do e-mail (vazio = antes de 16/10/2026). */
  origem: string | null
}
/** Um aviso de fim do teste enviado (faltando 7 dias — só modelo com cartão —, 3 dias ou na véspera). */
export interface LinhaAvisoFimTeste {
  nome: string | null; email: string
  etapa: 'Faltando 7 dias' | 'Faltando 3 dias' | 'Véspera'; enviadoEm: string
  whatsapp: 'não enviado' | 'enviado' | 'entregue' | 'lido' | 'falhou'
  emailStatus: 'não enviado' | 'enviado' | 'aberto' | 'clicou'
  /** Assinou depois do aviso? Com a origem gravada na assinatura. */
  assinou: string | null
}
export interface FunilAviso {
  email: { enviados: number; abertos: number; clicaram: number; assinaram: number }
  whatsapp: { enviados: number; entregues: number; lidos: number; assinaram: number }
}
/** Abriu a tela de pagamento do Stripe e saiu sem concluir (e não assinou depois). */
export interface LinhaPagamentoNaoConcluido {
  nome: string | null; email: string; celular: string | null
  plano: string; periodo: 'Mensal' | 'Anual'
  abertoEm: string; origem: string | null
  /** Situação de hoje: ainda no teste (até quando) ou no gratuito. */
  situacao: string
}
export interface LinhaCancelamento {
  nome: string; plano: string; canceladoEm: string; dias: number
  /** Para o Rogério chamar a pessoa (null se a conta foi excluída ou não há celular). */
  email: string; celular: string | null
  motivo: string | null; comentario: string | null; reembolsado: boolean
  /** Cancelada ainda no teste grátis: nunca houve cobrança, e o acesso segue até o fim do teste. */
  noTeste: boolean
}
/** Modelo com cartão (contas criadas depois da virada): quem precisa de atenção. */
export interface LinhaModeloNovo {
  nome: string | null; email: string; celular: string | null
  situacao: 'Cadastro não concluído' | 'Cartão recusado' | 'Pausada'
  /** Plano escolhido, motivo da pausa, prazo do cartão ou data de exclusão. */
  detalhe: string
  desde: string
}
export interface LinhaOrigem { origem: string; cadastros: number; assinaram: number }
export interface LinhaTempo { faixa: string; cadastros: number; pagantes: number }

// Dias de teste grátis. É o marco que separa "desistiu ainda no teste" de
// "ficou depois do teste".
const DIAS_TESTE = 14

export interface PainelNegocio {
  resumo: {
    cadastros: number; emTeste: number; assinantes: number; gratuito: number; cancelaram: number
    receitaMensalCentavos: number
    /** Pagantes + contratadas no teste que ainda não tiveram a primeira cobrança. */
    contratadas: number; aguardandoCobranca: number; receitaPrevistaCentavos: number
    cortesia: number; convidados: number; incompletos: number; semUso: number
    /** Com filho cadastrado há mais de 72 horas e nenhuma atividade. */
    semAtividade72h: number
    pagantesBasico: number; pagantesFamilia: number; pagantesPlus: number
    /** Modelo com cartão: cadastro sem cartão, cobrança recusada, conta pausada. */
    interrompidos: number; cartaoRecusado: number; pausadas: number
  }
  funil: { criaram: number; concluiram: number; comFilho: number; usaramIa: number; assinaram: number; cancelaram: number }
  /** O que aconteceu em relação aos 14 dias de teste. Grupos sem sobreposição. */
  retencao: { excluiuNoTeste: number; ficouGratis: number; pagandoApos: number; cancelouApos: number; excluiuApos: number }
  /** Há quanto tempo estão na base: cadastros (pela criação da conta) e pagantes (pelo início da assinatura). */
  tempoDeBase: LinhaTempo[]
  emTeste: LinhaTeste[]
  semUso: LinhaSemUso[]
  redeApoio: LinhaRedeApoio[]
  pagamentoNaoConcluido: LinhaPagamentoNaoConcluido[]
  avisosFimTeste: LinhaAvisoFimTeste[]
  funilAviso: FunilAviso
  semAtividade: LinhaSemAtividade[]
  modeloNovo: LinhaModeloNovo[]
  assinantes: LinhaAssinante[]
  cancelamentos: LinhaCancelamento[]
  origem: LinhaOrigem[]
  campanhas: LinhaOrigem[]
  /** Falhas parciais (ex.: Stripe fora do ar) — o resto do painel continua valendo. */
  avisos: string[]
}

const MOTIVOS = MOTIVOS_CANCELAMENTO
const PLANO: Record<string, string> = { basico: 'Básico', familia: 'Família', plus: 'Família Plus' }
const ORIGEM: Record<string, string> = { app: 'App (tela Planos)', whatsapp: 'WhatsApp', email: 'E-mail' }

// PostgREST devolve no máximo 1000 linhas por chamada — o mesmo teto mudo que
// já escondeu dados neste projeto. Pagina até o fim.
async function todas<T>(tabela: string, colunas: string): Promise<T[]> {
  const admin = createAdminClient()
  const out: T[] = []
  for (let de = 0; ; de += 1000) {
    const { data, error } = await admin.from(tabela).select(colunas).range(de, de + 999)
    if (error) throw new Error(`${tabela}: ${error.code}`)
    out.push(...((data ?? []) as T[]))
    if (!data || data.length < 1000) return out
  }
}

async function todosUsuarios() {
  const admin = createAdminClient()
  const out: { id: string; email: string; criado: string; ultimoAcesso: string | null; confirmado: boolean }[] = []
  for (let page = 1; page <= 50; page++) {
    const { data, error } = await admin.auth.admin.listUsers({ page, perPage: 1000 })
    if (error) throw new Error('auth.users')
    for (const u of data.users) {
      out.push({ id: u.id, email: u.email ?? '', criado: u.created_at, ultimoAcesso: u.last_sign_in_at ?? null, confirmado: !!u.email_confirmed_at })
    }
    if (data.users.length < 1000) break
  }
  return out
}

const idDe = (c: string | Stripe.Customer | Stripe.DeletedCustomer) => (typeof c === 'string' ? c : c.id)
function clienteVivo(c: string | Stripe.Customer | Stripe.DeletedCustomer): Stripe.Customer | null {
  return typeof c === 'string' || ('deleted' in c && c.deleted) ? null : (c as Stripe.Customer)
}
const iso = (segundos: number | null | undefined) => (segundos ? new Date(segundos * 1000).toISOString() : null)

export async function montarPainel(): Promise<PainelNegocio> {
  const admin = createAdminClient()
  const avisos: string[] = []
  const agora = Date.now()

  type Perfil = { user_id: string; full_name: string | null; phone: string | null; acquisition_source: string | null; profile_completed_at: string | null; signup_attribution: Record<string, unknown> | null }
  type Sub = {
    user_id: string; plan: string | null; status: string | null; trial_ends_at: string | null; stripe_customer_id: string | null; stripe_subscription_id: string | null
    oferta: string | null; billing_interval: string | null; pause_reason: string | null; paused_at: string | null; delete_after: string | null; payment_failed_at: string | null
  }
  type Membro = { user_id: string; role: string | null; family_id: string; access_role: string | null; joined_at: string | null }
  type Uso = { user_id: string; filhos: number; atividades: number; usou_ia: boolean }

  type Aviso = { user_id: string; etapa: string; enviado_em: string; whatsapp: boolean; email: boolean; email_aberto_em: string | null; email_clicado_em: string | null }
  type MsgWa = { user_id: string | null; status: string | null; sent_at: string | null; kind: string | null }
  const [usuarios, perfis, subs, membros, familias, lembretes, excluidas, filhosDatas, usoRes, avisos_, msgsWa] = await Promise.all([
    todosUsuarios(),
    todas<Perfil>('profiles', 'user_id, full_name, phone, acquisition_source, profile_completed_at, signup_attribution'),
    todas<Sub>('subscriptions', 'user_id, plan, status, trial_ends_at, stripe_customer_id, stripe_subscription_id, oferta, billing_interval, pause_reason, paused_at, delete_after, payment_failed_at'),
    todas<Membro>('family_members', 'user_id, role, family_id, access_role, joined_at'),
    todas<{ id: string; created_by: string | null }>('families', 'id, created_by'),
    todas<{ user_id: string; enviado_em: string }>('cadastro_lembretes', 'user_id, enviado_em'),
    todas<{ dias_de_conta: number; convidado: boolean; situacao: string }>('contas_excluidas', 'dias_de_conta, convidado, situacao'),
    // Só as datas: o painel nunca lê nome nem dados dos filhos.
    todas<{ user_id: string; created_at: string }>('children', 'user_id, created_at'),
    admin.rpc('admin_uso_por_usuario'),
    todas<Aviso>('aviso_fim_teste', 'user_id, etapa, enviado_em, whatsapp, email, email_aberto_em, email_clicado_em'),
    todas<MsgWa>('whatsapp_messages', 'user_id, status, sent_at, kind').then(l => l.filter(m => m.kind === 'fim_teste')),
  ])
  if (usoRes.error) avisos.push('Não consegui ler as contagens de uso.')
  if (!process.env.RESEND_API_KEY) avisos.push('O lembrete por e-mail para quem cadastrou e não usou está parado: falta a chave RESEND_API_KEY na Vercel.')
  const lembreteDe = new Map(lembretes.map(l => [l.user_id, l.enviado_em]))
  const primeiroFilhoDe = new Map<string, string>()
  for (const f of filhosDatas) {
    const atual = primeiroFilhoDe.get(f.user_id)
    if (!atual || f.created_at < atual) primeiroFilhoDe.set(f.user_id, f.created_at)
  }

  const perfilDe = new Map(perfis.map(p => [p.user_id, p]))
  const subDe = new Map(subs.map(s => [s.user_id, s]))
  const usoDe = new Map(((usoRes.data ?? []) as Uso[]).map(u => [u.user_id, u]))
  // Rede de apoio = quem participa da família de OUTRA pessoa e não cadastrou
  // filho próprio. Não basta "não é dono de nenhuma família": quem entra por
  // convite pode ganhar também uma família própria, vazia, criada no primeiro
  // acesso — e por isso aparecia como usuário principal que "cadastrou e não
  // usou" (caso real de 10/10/2026). Quem tem filho próprio é principal.
  const conviteDe = new Map<string, Membro>()
  for (const m of membros) if (m.role !== 'owner' && !conviteDe.has(m.user_id)) conviteDe.set(m.user_id, m)
  const convidados = new Set([...conviteDe.keys()].filter(id => (usoDe.get(id)?.filhos ?? 0) === 0))
  const donoDaFamilia = new Map(familias.map(f => [f.id, f.created_by]))
  const ACESSO: Record<string, string> = { read_only: 'Apenas leitura', logistics_editor: 'Leitura + logística', full_editor: 'Acesso completo' }
  const usuarioDe = new Map(usuarios.map(u => [u.id, u]))

  // ── Stripe: assinaturas (todas), para pagantes, receita e cancelamentos ──
  let stripeSubs: Stripe.Subscription[] = []
  let sessoes: Stripe.Checkout.Session[] = []
  const clientesReembolsados = new Set<string>()
  try {
    stripeSubs = await stripe.subscriptions
      .list({ status: 'all', limit: 100, expand: ['data.customer'] })
      .autoPagingToArray({ limit: 2000 })
    // Telas de pagamento abertas nos últimos 30 dias — para achar quem desistiu.
    sessoes = await stripe.checkout.sessions
      .list({ limit: 100, created: { gte: Math.floor(Date.now() / 1000) - 30 * 86_400 }, expand: ['data.line_items'] })
      .autoPagingToArray({ limit: 1000 })
    const cobrancas = await stripe.charges.list({ limit: 100 }).autoPagingToArray({ limit: 1000 })
    for (const c of cobrancas) {
      if (c.amount_refunded > 0 && c.customer) clientesReembolsados.add(idDe(c.customer))
    }
  } catch {
    avisos.push('Não consegui consultar o Stripe agora: assinantes, receita e cancelamentos podem estar incompletos.')
  }

  const quem = (s: Stripe.Subscription) => {
    const u = usuarioDe.get(s.metadata?.user_id ?? '')
    const c = clienteVivo(s.customer)
    const p = u ? perfilDe.get(u.id) : undefined
    return {
      userId: u?.id ?? null,
      nome: p?.full_name || c?.name || '(conta excluída)',
      email: u?.email || c?.email || '',
      celular: (u ? perfilDe.get(u.id)?.phone : null) || c?.phone || null,
    }
  }
  const descreve = (s: Stripe.Subscription) => {
    const item = s.items.data[0]
    const info = item?.price ? planoDoPreco(item.price) : null
    const anual = (info?.interval ?? item?.price?.recurring?.interval) === 'year'
    return {
      item,
      chave: info?.plan ?? null,
      plano: PLANO[info?.plan ?? ''] ?? 'Plano',
      periodo: (anual ? 'Anual' : 'Mensal') as 'Anual' | 'Mensal',
      centavos: item?.price?.unit_amount ?? 0,
      lancamento: ehPrecoLancamento(item?.price),
    }
  }

  const pagas = stripeSubs.filter(s => s.status === 'active' || s.status === 'past_due')
  // Contratadas durante o teste grátis: passaram pelo pagamento e deixaram o
  // cartão, mas a primeira cobrança só acontece quando o teste terminar. Não
  // são pagantes ainda. Quem já pediu o cancelamento não será cobrado: fica fora.
  // No Stripe, cancelar no teste NÃO muda a situação para "cancelada": a
  // assinatura segue "em teste" com o fim agendado (`cancel_at`) e só vira
  // "cancelada" quando o teste acaba. Sem olhar para isso, o cancelamento só
  // apareceria no painel duas semanas depois.
  const saindo = (s: Stripe.Subscription) => !!s.cancel_at_period_end || !!s.cancel_at
  const aguardando = stripeSubs.filter(s => s.status === 'trialing' && !saindo(s))
  const canceladasNoTeste = stripeSubs.filter(s => s.status === 'trialing' && saindo(s))
  const canceladas = stripeSubs.filter(s => s.status === 'canceled')
  // Quem contratou no teste também assinou (passou pelo pagamento e deixou o cartão).
  const jaAssinaram = stripeSubs.filter(s => s.status !== 'incomplete' && s.status !== 'incomplete_expired')

  const assinantes: LinhaAssinante[] = [...pagas, ...aguardando]
    .map(s => {
      const noTeste = s.status === 'trialing'
      const d = descreve(s), q = quem(s)
      const fimPeriodo = (d.item as unknown as { current_period_end?: number } | undefined)?.current_period_end
      return {
        nome: q.nome, email: q.email, plano: d.plano, lancamento: d.lancamento, periodo: d.periodo,
        centavos: d.centavos, cancelaNoFim: s.cancel_at_period_end,
        proximaCobranca: s.cancel_at_period_end ? null : iso(noTeste ? (s.trial_end ?? fimPeriodo) : fimPeriodo),
        desde: iso(s.start_date) as string,
        aguardandoPrimeiraCobranca: noTeste,
        origem: ORIGEM[s.metadata?.origem ?? ''] ?? null,
      }
    })
    .sort((a, b) => b.desde.localeCompare(a.desde))

  // Abriu o pagamento e não concluiu: sessão de checkout aberta ou expirada, de
  // quem não tem NENHUMA assinatura (nem antes, nem depois). Uma linha por
  // pessoa, a tentativa mais recente.
  const comAssinatura = new Set(stripeSubs.map(s => s.metadata?.user_id).filter(Boolean) as string[])
  const naoConcluido = new Map<string, LinhaPagamentoNaoConcluido>()
  for (const ss of [...sessoes].sort((a, b) => b.created - a.created)) {
    const uid = ss.client_reference_id ?? ss.metadata?.user_id ?? ''
    if (ss.mode !== 'subscription' || ss.status === 'complete' || !uid || comAssinatura.has(uid) || naoConcluido.has(uid)) continue
    const u = usuarioDe.get(uid); if (!u) continue
    const p = perfilDe.get(uid), s = subDe.get(uid)
    const fim = s?.trial_ends_at ? new Date(s.trial_ends_at).getTime() : 0
    // Sessões anteriores a 16/10/2026 não guardam plano/ciclo na metadata: vêm do preço.
    const preco = ss.line_items?.data[0]?.price
    const doPreco = preco ? planoDoPreco(preco) : null
    naoConcluido.set(uid, {
      nome: p?.full_name ?? null, email: u.email, celular: p?.phone ?? null,
      plano: PLANO[ss.metadata?.plan ?? doPreco?.plan ?? ''] ?? 'Plano',
      periodo: (ss.metadata?.interval ?? doPreco?.interval ?? preco?.recurring?.interval) === 'year' ? 'Anual' : 'Mensal',
      abertoEm: iso(ss.created) as string,
      origem: ORIGEM[ss.metadata?.origem ?? ''] ?? null,
      situacao: s?.status === 'trialing' && fim > agora
        ? `em teste até ${new Date(fim).toLocaleDateString('pt-BR', { day: '2-digit', month: '2-digit', timeZone: 'America/Sao_Paulo' })}`
        : 'no gratuito',
    })
  }
  const pagamentoNaoConcluido = [...naoConcluido.values()]

  // ── Aviso de fim do teste: quem recebeu, abriu, clicou, assinou ─────────
  // WhatsApp: o status vem do webhook da Meta (whatsapp_messages), casado pelo
  // envio do mesmo dia. Clique no botão do WhatsApp não é medido por pessoa (o
  // link é fixo no modelo da Meta) — só "assinou por WhatsApp".
  const assinaturaDe = new Map<string, Stripe.Subscription>()
  for (const s of jaAssinaram) { const uid = s.metadata?.user_id; if (uid && !assinaturaDe.has(uid)) assinaturaDe.set(uid, s) }
  const funilAviso: FunilAviso = { email: { enviados: 0, abertos: 0, clicaram: 0, assinaram: 0 }, whatsapp: { enviados: 0, entregues: 0, lidos: 0, assinaram: 0 } }
  const assinouPor = new Map<string, string | null>()
  const avisosFimTeste: LinhaAvisoFimTeste[] = avisos_
    .sort((a, b) => b.enviado_em.localeCompare(a.enviado_em))
    .map(a => {
      const u = usuarioDe.get(a.user_id), p = perfilDe.get(a.user_id)
      const enviado = new Date(a.enviado_em).getTime()
      const msg = msgsWa
        .filter(m => m.user_id === a.user_id && m.sent_at && Math.abs(new Date(m.sent_at).getTime() - enviado) < 30 * 60_000)
        .sort((x, y) => (y.sent_at ?? '').localeCompare(x.sent_at ?? ''))[0]
      const wa: LinhaAvisoFimTeste['whatsapp'] = !a.whatsapp ? 'não enviado'
        : msg?.status === 'read' ? 'lido' : msg?.status === 'delivered' ? 'entregue' : msg?.status === 'failed' ? 'falhou' : 'enviado'
      const em: LinhaAvisoFimTeste['emailStatus'] = !a.email ? 'não enviado' : a.email_clicado_em ? 'clicou' : a.email_aberto_em ? 'aberto' : 'enviado'
      const sub = assinaturaDe.get(a.user_id)
      const depois = sub && sub.created * 1000 >= enviado - 60_000
      const origemSub = depois ? (s => ORIGEM[s] ?? 'origem não registrada')(sub!.metadata?.origem ?? '') : null
      if (a.email) { funilAviso.email.enviados++; if (em === 'aberto' || em === 'clicou') funilAviso.email.abertos++; if (em === 'clicou') funilAviso.email.clicaram++ }
      if (a.whatsapp) { funilAviso.whatsapp.enviados++; if (wa === 'entregue' || wa === 'lido') funilAviso.whatsapp.entregues++; if (wa === 'lido') funilAviso.whatsapp.lidos++ }
      if (depois) assinouPor.set(a.user_id, sub!.metadata?.origem ?? null)
      return {
        nome: p?.full_name ?? null, email: u?.email ?? '(conta excluída)',
        etapa: a.etapa === 'd1' ? 'Véspera' : a.etapa === 'd7' ? 'Faltando 7 dias' : 'Faltando 3 dias', enviadoEm: a.enviado_em,
        whatsapp: wa, emailStatus: em, assinou: origemSub,
      }
    })
  // "assinaram" conta pessoas (não avisos), pela origem gravada na assinatura
  for (const origem of assinouPor.values()) {
    if (origem === 'email') funilAviso.email.assinaram++
    if (origem === 'whatsapp') funilAviso.whatsapp.assinaram++
  }

  const porMes = (lista: Stripe.Subscription[]) => lista
    .reduce((soma, s) => { const d = descreve(s); return soma + (d.periodo === 'Anual' ? Math.round(d.centavos / 12) : d.centavos) }, 0)
  const receitaMensalCentavos = porMes(pagas.filter(s => !s.cancel_at_period_end))
  // O que passa a entrar por mês se todas as contratadas no teste forem cobradas.
  const receitaPrevistaCentavos = porMes(aguardando)

  const clientesPagantes = new Set(pagas.map(s => idDe(s.customer)))
  const cancelamentos: LinhaCancelamento[] = [...canceladas, ...canceladasNoTeste]
    .map(s => {
      const d = descreve(s), q = quem(s)
      const fim = s.ended_at ?? s.canceled_at ?? s.start_date
      const fb = s.cancellation_details?.feedback ?? null
      return {
        nome: q.nome, plano: `${d.plano} ${d.periodo.toLowerCase()}`,
        email: q.email, celular: q.celular,
        canceladoEm: iso(fim) as string,
        dias: Math.max(0, Math.round((fim - s.start_date) / 86_400)),
        motivo: fb ? (MOTIVOS[fb] ?? fb) : null,
        comentario: s.cancellation_details?.comment ?? null,
        reembolsado: clientesReembolsados.has(idDe(s.customer)),
        noTeste: s.status === 'trialing',
      }
    })
    .sort((a, b) => b.canceladoEm.localeCompare(a.canceladoEm))
  const clientesContratados = new Set(aguardando.map(s => idDe(s.customer)))
  const cancelaram = new Set([...canceladas, ...canceladasNoTeste].map(s => idDe(s.customer))
    .filter(c => !clientesPagantes.has(c) && !clientesContratados.has(c))).size
  const usuariosQueCancelaramNoTeste = new Set(canceladasNoTeste.map(s => s.metadata?.user_id).filter(Boolean) as string[])

  // ── Em relação aos 14 dias de teste ───────────────────────────────────
  // O marco é a criação da conta (quando o teste começa). Se a conta já foi
  // excluída, o melhor substituto é a criação do cliente no Stripe.
  const inicioDe = (s: Stripe.Subscription): number => {
    const u = usuarioDe.get(s.metadata?.user_id ?? '')
    if (u) return new Date(u.criado).getTime()
    const c = clienteVivo(s.customer)
    return ((c?.created ?? s.start_date) as number) * 1000
  }
  // "Cancelou a conta no teste" vem do registro anônimo de exclusões: quem
  // apaga a conta some de todo o resto, então é o único lugar onde ela ainda
  // conta. Convidado não tem teste próprio; cortesia é dos administradores.
  const exclusoes = excluidas.filter(e => !e.convidado && e.situacao !== 'cortesia')
  const retencao = {
    excluiuNoTeste: exclusoes.filter(e => e.dias_de_conta <= DIAS_TESTE).length,
    ficouGratis: 0, pagandoApos: 0, cancelouApos: 0,
    excluiuApos: exclusoes.filter(e => e.dias_de_conta > DIAS_TESTE).length,
  }
  const jaContado = new Set<string>()
  // Quem cancelou e não paga hoje: uma vez por cliente, pelo cancelamento mais recente.
  for (const s of [...canceladas].sort((a, b) => (b.ended_at ?? 0) - (a.ended_at ?? 0))) {
    const cli = idDe(s.customer)
    if (clientesPagantes.has(cli) || jaContado.has(cli)) continue
    jaContado.add(cli)
    // Vale o momento em que a pessoa PEDIU o cancelamento: quem cancela no
    // teste só tem a assinatura encerrada no 14º dia, e contaria como "depois".
    const fim = ((s.canceled_at ?? s.ended_at ?? s.start_date) as number) * 1000
    // Só a assinatura cancelada DEPOIS do teste entra aqui; cancelar a
    // assinatura dentro dos 14 dias devolve a pessoa ao teste/gratuito.
    if (fim - inicioDe(s) > DIAS_TESTE * DIA) retencao.cancelouApos++
  }
  const pagantesContados = new Set<string>()
  let pagantesBasico = 0, pagantesFamilia = 0, pagantesPlus = 0
  const inicioDosPagantes: number[] = []
  for (const s of pagas) {
    const cli = idDe(s.customer)
    if (pagantesContados.has(cli)) continue
    pagantesContados.add(cli)
    const chave = descreve(s).chave
    if (chave === 'plus') pagantesPlus++; else if (chave === 'basico') pagantesBasico++; else pagantesFamilia++
    inicioDosPagantes.push(s.start_date * 1000)
    if (agora - inicioDe(s) > DIAS_TESTE * DIA) retencao.pagandoApos++
  }
  const usuariosQueCancelaram = new Set(canceladas.map(s => s.metadata?.user_id).filter(Boolean) as string[])
  const usuariosPagantes = new Set(pagas.map(s => s.metadata?.user_id).filter(Boolean) as string[])

  // ── Situação de cada cadastro ─────────────────────────────────────────
  const usuariosQueAssinaram = new Set(jaAssinaram.map(s => s.metadata?.user_id).filter(Boolean) as string[])
  const emTeste: LinhaTeste[] = []
  const semUso: LinhaSemUso[] = []
  const redeApoio: LinhaRedeApoio[] = []
  const semAtividade: LinhaSemAtividade[] = []
  const modeloNovo: LinhaModeloNovo[] = []
  const curta = (iso: string) => new Date(iso).toLocaleDateString('pt-BR', { day: '2-digit', month: '2-digit', timeZone: 'America/Sao_Paulo' })
  const cadastrosEm: number[] = []
  let gratuito = 0, cortesia = 0, incompletos = 0, nConvidados = 0, concluiram = 0, comFilho = 0, usaramIa = 0
  const porOrigem = new Map<string, LinhaOrigem>()
  const porCampanha = new Map<string, LinhaOrigem>()
  const soma = (mapa: Map<string, LinhaOrigem>, chave: string, assinou: boolean) => {
    const l = mapa.get(chave) ?? { origem: chave, cadastros: 0, assinaram: 0 }
    l.cadastros++; if (assinou) l.assinaram++
    mapa.set(chave, l)
  }

  for (const u of usuarios) {
    const p = perfilDe.get(u.id), s = subDe.get(u.id), uso = usoDe.get(u.id)
    if (p?.profile_completed_at) concluiram++
    if ((uso?.filhos ?? 0) > 0) comFilho++
    if (uso?.usou_ia) usaramIa++

    const assinou = usuariosQueAssinaram.has(u.id)
    const ehConvidado = convidados.has(u.id)
    if (!ehConvidado) {
      soma(porOrigem, p?.acquisition_source || 'Não informou', assinou)
      const utm = p?.signup_attribution?.utm_source
      if (typeof utm === 'string' && utm) {
        const camp = p?.signup_attribution?.utm_campaign
        soma(porCampanha, typeof camp === 'string' && camp ? `${utm} · ${camp}` : utm, assinou)
      }
    }

    const fimTeste = s?.trial_ends_at ? new Date(s.trial_ends_at).getTime() : 0
    if (ehConvidado) {
      nConvidados++
      const m = conviteDe.get(u.id) as Membro
      const dono = donoDaFamilia.get(m.family_id)
      const quem = dono ? (perfilDe.get(dono)?.full_name || usuarioDe.get(dono)?.email) : null
      redeApoio.push({
        nome: p?.full_name ?? null, email: u.email, celular: p?.phone ?? null,
        convidadoPor: quem || '—', acesso: ACESSO[m.access_role ?? ''] ?? '—',
        entrouEm: m.joined_at ?? u.criado, ultimoAcesso: u.ultimoAcesso,
      })
    }
    // Modelo com cartão: estas situações não existem no modelo antigo e não são
    // "gratuito" — a conta não tem plano nenhum até assinar ou reativar.
    else if (s?.oferta === 'v2' && (s.status === 'incompleto' || s.status === 'paused')) {
      const pausada = s.status === 'paused'
      modeloNovo.push({
        nome: p?.full_name ?? null, email: u.email, celular: p?.phone ?? null,
        situacao: pausada ? 'Pausada' : 'Cadastro não concluído',
        detalhe: pausada
          ? `${s.pause_reason === 'pagamento' ? 'cartão não regularizado' : 'assinatura cancelada'}${s.delete_after ? ` · apaga em ${curta(s.delete_after)}` : ''}`
          : `escolheu ${PLANO[s.plan ?? ''] ?? 'um plano'} ${s.billing_interval === 'year' ? 'anual' : 'mensal'} · não cadastrou o cartão`,
        desde: (pausada ? s.paused_at : null) ?? u.criado,
      })
    }
    else if (!p?.profile_completed_at) incompletos++
    else if (s?.status === 'trialing' && fimTeste > agora) {
      emTeste.push({
        nome: p.full_name || '—', email: u.email, celular: p.phone,
        fimDoTeste: s.trial_ends_at as string,
        diasRestantes: Math.max(0, Math.ceil((fimTeste - agora) / DIA)),
        deixouCartao: !!s.stripe_subscription_id && !usuariosQueCancelaramNoTeste.has(u.id),
        cancelouAssinatura: usuariosQueCancelaramNoTeste.has(u.id),
        origem: p.acquisition_source || 'Não informou',
        filhos: uso?.filhos ?? 0, atividades: uso?.atividades ?? 0, ultimoAcesso: u.ultimoAcesso,
      })
    } else if (s?.status === 'active' && s.plan && s.plan !== 'free') {
      if (!s.stripe_customer_id) cortesia++
    } else {
      gratuito++
      // Passou dos 14 dias, nunca cancelou nada e não paga: ficou no gratuito.
      const idade = agora - new Date(u.criado).getTime()
      if (idade > DIAS_TESTE * DIA && !usuariosQueCancelaram.has(u.id) && !usuariosPagantes.has(u.id)) retencao.ficouGratis++
    }
    if (s?.oferta === 'v2' && s.status === 'past_due') {
      const prazo = s.payment_failed_at ? new Date(new Date(s.payment_failed_at).getTime() + 7 * DIA).toISOString() : null
      modeloNovo.push({
        nome: p?.full_name ?? null, email: u.email, celular: p?.phone ?? null, situacao: 'Cartão recusado',
        detalhe: `${PLANO[s.plan ?? ''] ?? 'Plano'}${prazo ? ` · pausa em ${curta(prazo)} se não atualizar` : ''}`,
        desde: s.payment_failed_at ?? u.criado,
      })
    }
    if (!ehConvidado) cadastrosEm.push(new Date(u.criado).getTime())

    // Cadastrou e não usou: sem nenhum filho. Convidado usa os filhos da
    // família de quem convidou, e conta cortesia é dos administradores.
    const ehCortesia = s?.status === 'active' && !!s.plan && s.plan !== 'free' && !s.stripe_customer_id
    if (!ehConvidado && !ehCortesia && (uso?.filhos ?? 0) === 0) {
      semUso.push({
        nome: p?.full_name ?? null, email: u.email, celular: p?.phone ?? null, origem: p?.acquisition_source ?? null,
        criadoEm: u.criado, emailConfirmado: u.confirmado, cadastroConcluido: !!p?.profile_completed_at,
        fimDoTeste: s?.status === 'trialing' && fimTeste > agora ? s.trial_ends_at : null,
        ultimoAcesso: u.ultimoAcesso, lembreteEm: lembreteDe.get(u.id) ?? null,
      })
    }
    // Deu o primeiro passo (filho) e parou antes do segundo (atividade).
    const filhoEm = primeiroFilhoDe.get(u.id)
    if (!ehConvidado && !ehCortesia && filhoEm && (uso?.atividades ?? 0) === 0) {
      semAtividade.push({
        nome: p?.full_name ?? null, email: u.email, celular: p?.phone ?? null,
        filhoEm, passou72h: agora - new Date(filhoEm).getTime() > 72 * 3_600_000,
        fimDoTeste: s?.status === 'trialing' && fimTeste > agora ? s.trial_ends_at : null,
        ultimoAcesso: u.ultimoAcesso,
      })
    }
  }

  const MES = 30 * DIA
  const faixas: [string, number, number][] = [
    ['Menos de 1 mês', 0, MES], ['De 1 a 3 meses', MES, 3 * MES], ['De 3 a 6 meses', 3 * MES, 6 * MES],
    ['De 6 meses a 1 ano', 6 * MES, 365 * DIA], ['Mais de 1 ano', 365 * DIA, Infinity],
  ]
  const naFaixa = (datas: number[], de: number, ate: number) => datas.filter(d => agora - d >= de && agora - d < ate).length
  const tempoDeBase: LinhaTempo[] = faixas.map(([faixa, de, ate]) => ({
    faixa, cadastros: naFaixa(cadastrosEm, de, ate), pagantes: naFaixa(inicioDosPagantes, de, ate),
  }))
  emTeste.sort((a, b) => a.fimDoTeste.localeCompare(b.fimDoTeste))
  semUso.sort((a, b) => b.criadoEm.localeCompare(a.criadoEm))
  redeApoio.sort((a, b) => (b.entrouEm ?? '').localeCompare(a.entrouEm ?? ''))
  semAtividade.sort((a, b) => a.filhoEm.localeCompare(b.filhoEm))
  modeloNovo.sort((a, b) => a.situacao.localeCompare(b.situacao) || b.desde.localeCompare(a.desde))
  const ordena = (m: Map<string, LinhaOrigem>) => [...m.values()].sort((a, b) => b.cadastros - a.cadastros)

  return {
    resumo: {
      cadastros: usuarios.length, emTeste: emTeste.length, assinantes: pagas.length, gratuito, cancelaram,
      receitaMensalCentavos,
      contratadas: pagas.length + aguardando.length, aguardandoCobranca: aguardando.length, receitaPrevistaCentavos,
      cortesia, convidados: nConvidados, incompletos, semUso: semUso.length, pagantesBasico, pagantesFamilia, pagantesPlus,
      interrompidos: modeloNovo.filter(l => l.situacao === 'Cadastro não concluído').length,
      cartaoRecusado: modeloNovo.filter(l => l.situacao === 'Cartão recusado').length,
      pausadas: modeloNovo.filter(l => l.situacao === 'Pausada').length,
      semAtividade72h: semAtividade.filter(l => l.passou72h).length,
    },
    funil: {
      criaram: usuarios.length, concluiram, comFilho, usaramIa,
      assinaram: new Set(jaAssinaram.map(s => idDe(s.customer))).size,
      cancelaram,
    },
    retencao, tempoDeBase,
    emTeste, semUso, redeApoio, pagamentoNaoConcluido, avisosFimTeste, funilAviso, semAtividade, modeloNovo, assinantes, cancelamentos, origem: ordena(porOrigem), campanhas: ordena(porCampanha), avisos,
  }
}
