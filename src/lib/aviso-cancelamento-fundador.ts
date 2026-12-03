// Server-only: e-mail ao Rogério a cada cancelamento, para ele falar com a
// pessoa no mesmo dia (pedido de 03/12/2026).
//
// Sai em dois caminhos:
//  · cancelamento pela tela Planos (/api/stripe/cancel), com o motivo escolhido;
//  · exclusão da conta com assinatura viva (lib/excluir-conta.ts), sem motivo.
//    Neste caso o e-mail é montado ANTES de apagar o banco: depois não há mais
//    nome nem celular.
//
// O destinatário é lido do Supabase Auth pelo id (o e-mail não fica no código).
// Falhar aqui nunca pode atrapalhar o cancelamento: quem chama ignora o erro.
// Leva só dados de cadastro e contagens de uso — nunca o conteúdo da família.

import type { createAdminClient } from '@/lib/supabase/server'
import { enviarEmail } from '@/lib/email'
import { formatPhoneBR } from '@/lib/cpf'

type Admin = ReturnType<typeof createAdminClient>

/** Quem recebe o aviso: rogerbolzani (mesmo id de lib/admin-ids.ts). */
const DESTINATARIO_ID = '4edd5b7b-cb66-4357-87b4-89bfabca1691'

/** Motivos do Stripe (`cancellation_details.feedback`) em português. */
export const MOTIVOS_CANCELAMENTO: Record<string, string> = {
  too_expensive: 'está caro', unused: 'não usa o suficiente', missing_features: 'faltou um recurso',
  switched_service: 'foi para outro serviço', too_complex: 'achou complicado',
  low_quality: 'teve problemas com o app', customer_service: 'atendimento', other: 'outro motivo',
}
const PLANO: Record<string, string> = { basico: 'Básico', familia: 'Família', plus: 'Família Plus', free: 'Gratuito' }

/** Link wa.me a partir do celular salvo no perfil (com ou sem 55 e máscara). */
export function linkWhatsApp(celular: string | null | undefined): string | null {
  const d = (celular ?? '').replace(/\D/g, '')
  if (d.length === 10 || d.length === 11) return `https://wa.me/55${d}`
  if ((d.length === 12 || d.length === 13) && d.startsWith('55')) return `https://wa.me/${d}`
  return null
}

function esc(s: string): string {
  return s.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;')
}
const FUSO = 'America/Sao_Paulo'
const dataBR = (iso: string | null | undefined) =>
  iso ? new Date(iso).toLocaleDateString('pt-BR', { timeZone: FUSO, day: '2-digit', month: '2-digit', year: 'numeric' }) : '—'

export async function avisarFundadorDoCancelamento(
  admin: Admin,
  userId: string,
  info: { forma: 'cancelou' | 'excluiu'; motivo?: string | null; comentario?: string | null },
): Promise<void> {
  const [destRes, userRes, perfilRes, subRes, filhosRes, ativRes] = await Promise.all([
    admin.auth.admin.getUserById(DESTINATARIO_ID),
    admin.auth.admin.getUserById(userId),
    admin.from('profiles').select('full_name, phone').eq('user_id', userId).maybeSingle(),
    admin.from('subscriptions').select('plan, status, billing_interval, trial_ends_at').eq('user_id', userId).maybeSingle(),
    admin.from('children').select('id', { count: 'exact', head: true }).eq('user_id', userId),
    admin.from('activities').select('id', { count: 'exact', head: true }).eq('user_id', userId),
  ])
  const para = destRes.data.user?.email
  if (!para) { console.error('[aviso-cancelamento] destinatário sem e-mail'); return }

  const u = userRes.data.user
  const nome = (perfilRes.data?.full_name as string | null) || u?.email || 'Sem nome'
  const celular = (perfilRes.data?.phone as string | null) ?? null
  const wa = linkWhatsApp(celular)
  const sub = subRes.data
  const plano = `${PLANO[sub?.plan as string] ?? 'Plano'}${sub?.billing_interval === 'year' ? ' anual' : sub?.billing_interval === 'month' ? ' mensal' : ''}`
  const noTeste = sub?.status === 'trialing'
  const diasDeConta = u?.created_at ? Math.max(0, Math.floor((Date.now() - new Date(u.created_at).getTime()) / 86_400_000)) : null
  const motivo = info.forma === 'excluiu'
    ? 'excluiu a conta (a exclusão não pede motivo)'
    : (info.motivo ? (MOTIVOS_CANCELAMENTO[info.motivo] ?? info.motivo) : 'não informado')
  const filhos = filhosRes.count ?? 0
  const atividades = ativRes.count ?? 0

  const linhas: [string, string][] = [
    ['Nome', nome],
    ['Celular', celular ? formatPhoneBR(celular) : 'não cadastrado'],
    ['E-mail', u?.email ?? '—'],
    ['Plano', `${plano}${noTeste ? ` · no teste grátis (até ${dataBR(sub?.trial_ends_at as string | null)}), sem cobrança` : ''}`],
    ['Conta criada', `${dataBR(u?.created_at)}${diasDeConta !== null ? ` (${diasDeConta === 0 ? 'hoje' : diasDeConta === 1 ? 'há 1 dia' : `há ${diasDeConta} dias`})` : ''}`],
    ['Uso', `${filhos} ${filhos === 1 ? 'filho' : 'filhos'} · ${atividades} ${atividades === 1 ? 'atividade' : 'atividades'}`],
    ['Motivo', motivo],
    ...(info.comentario ? [['Comentário', info.comentario] as [string, string]] : []),
  ]

  const assunto = info.forma === 'excluiu'
    ? `Conta excluída com assinatura: ${nome}`
    : `Cancelamento: ${nome} (${motivo})`

  const html = `<!doctype html><html lang="pt-BR"><body style="margin:0;background:#F8F3EA;padding:24px 12px">
  <table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="max-width:560px;margin:0 auto;background:#fff;border-radius:16px;padding:22px 24px;font:400 15px/1.5 -apple-system,Segoe UI,sans-serif;color:#1A2B1C">
    <tr><td style="font:700 19px/1.3 Georgia,serif;padding-bottom:12px">${info.forma === 'excluiu' ? 'Uma pessoa excluiu a conta com assinatura' : 'Uma pessoa cancelou a assinatura'}</td></tr>
    ${linhas.map(([k, v]) => `<tr><td style="padding:4px 0"><span style="color:rgba(26,43,28,.6)">${esc(k)}:</span> <b>${esc(v)}</b></td></tr>`).join('')}
    ${wa ? `<tr><td style="padding:18px 0 0"><a href="${wa}" style="display:inline-block;background:#25D366;color:#fff;text-decoration:none;font:700 14px -apple-system,Segoe UI,sans-serif;padding:11px 18px;border-radius:12px">Abrir conversa no WhatsApp</a></td></tr>` : ''}
    <tr><td style="padding:18px 0 0;font-size:12px;color:rgba(26,43,28,.55)">Aviso interno do Família em Dia, enviado só aos fundadores. Lista completa em Painel do negócio → Cancelamentos.</td></tr>
  </table></body></html>`
  const texto = [...linhas.map(([k, v]) => `${k}: ${v}`), ...(wa ? [`WhatsApp: ${wa}`] : [])].join('\n')

  const r = await enviarEmail(para, assunto, html, texto)
  if (!r.ok) console.error('[aviso-cancelamento] e-mail não enviado:', 'erro' in r ? r.erro : 'RESEND_API_KEY ausente')
}
