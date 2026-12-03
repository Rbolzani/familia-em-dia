import type { Metadata } from 'next'
import { notFound } from 'next/navigation'
import { fundadorLogado } from '@/lib/admin'
import { montarPainel } from '@/lib/admin-painel'
import { formatPhoneBR } from '@/lib/cpf'
import TesteAvisoBotao from './TesteAvisoBotao'
import { linkWhatsApp } from '@/lib/aviso-cancelamento-fundador'

// Nunca em cache e nunca indexada: a resposta depende de quem está logado e
// traz dados pessoais de todos os clientes.
export const dynamic = 'force-dynamic'
export const metadata: Metadata = { title: 'Painel do negócio', robots: { index: false, follow: false } }

const FUSO = 'America/Sao_Paulo'
const data = (iso: string | null) =>
  iso ? new Date(iso).toLocaleDateString('pt-BR', { timeZone: FUSO, day: '2-digit', month: '2-digit', year: 'numeric' }) : '—'
const reais = (centavos: number) => (centavos / 100).toLocaleString('pt-BR', { style: 'currency', currency: 'BRL' })
const pct = (parte: number, todo: number) => (todo > 0 ? Math.round((100 * parte) / todo) : 0)

function quando(diasRestantes: number) {
  if (diasRestantes <= 0) return 'hoje'
  if (diasRestantes === 1) return 'amanhã'
  return `em ${diasRestantes} dias`
}
function haQuanto(iso: string | null) {
  if (!iso) return 'nunca'
  const dias = Math.floor((Date.now() - new Date(iso).getTime()) / 86_400_000)
  if (dias <= 0) return 'hoje'
  if (dias === 1) return 'ontem'
  return `há ${dias} dias`
}
// Contato de quem cancelou: celular com link para o WhatsApp, senão o e-mail.
function Contato({ celular, email }: { celular: string | null; email: string }) {
  const wa = linkWhatsApp(celular)
  if (celular && wa) return <a className="adm-wa" href={wa} target="_blank" rel="noopener noreferrer">WhatsApp {formatPhoneBR(celular)}</a>
  return email ? <span className="adm-linha2">{email}</span> : null
}
const RECENTE_DIAS = 7
function recentesDe<T extends { canceladoEm: string }>(lista: T[]): T[] {
  const desde = Date.now() - RECENTE_DIAS * 86_400_000
  return lista.filter(c => new Date(c.canceladoEm).getTime() >= desde)
}

function uso(filhos: number, atividades: number) {
  if (filhos === 0) return 'sem filho cadastrado'
  return `${filhos} ${filhos === 1 ? 'filho' : 'filhos'} · ${atividades} ${atividades === 1 ? 'atividade' : 'atividades'}`
}

export default async function AdminPage() {
  // ⚠️ A ÚNICA porta desta página. Quem não é fundador recebe 404 — a mesma
  // resposta de um endereço que não existe — antes de qualquer consulta.
  // Sem sessão o proxy já mandou para o login; isto cobre quem está logado.
  if (!(await fundadorLogado())) notFound()

  const p = await montarPainel()
  const r = p.resumo
  const outros = [
    r.convidados > 0 && `${r.convidados} na rede de apoio (${r.convidados === 1 ? 'convidado' : 'convidados'} por link)`,
    r.incompletos > 0 && `${r.incompletos} com cadastro antigo não concluído`,
  ].filter(Boolean) as string[]

  const etapas: [string, number, string?][] = [
    ['Criaram conta', p.funil.criaram],
    ['Confirmaram o e-mail e entraram', p.funil.concluiram],
    ['Cadastraram um filho', p.funil.comFilho],
    ['Usaram a captura por IA', p.funil.usaramIa],
    ['Assinaram', p.funil.assinaram, '#FF6B5C'],
    ['Cancelaram', p.funil.cancelaram, '#9A8F7A'],
  ]
  const rt = p.retencao

  return (
    <div className="adm">
      <style>{CSS}</style>

      <header>
        <p className="adm-olho">Admin</p>
        <h1>Painel do negócio</h1>
        <p className="adm-sub">Somente leitura · atualizado ao abrir a página</p>
      </header>

      {p.avisos.map(a => <p key={a} className="adm-aviso">{a}</p>)}

      {(() => {
        // Destaque: quem cancelou nos últimos dias, para chamar no mesmo dia.
        const recentes = recentesDe(p.cancelamentos)
        if (recentes.length === 0) return null
        return (
          <section className="adm-alerta" aria-label="Cancelamentos recentes">
            <h2>{recentes.length === 1 ? '1 cancelamento' : `${recentes.length} cancelamentos`} nos últimos {RECENTE_DIAS} dias</h2>
            {recentes.map((c, i) => (
              <div className="adm-alerta-linha" key={c.nome + c.canceladoEm + i}>
                <b>{c.nome}</b> · {haQuanto(c.canceladoEm)} · {c.motivo ?? 'sem motivo'}
                {c.comentario && <q>{c.comentario}</q>}
                <Contato celular={c.celular} email={c.email} />
              </div>
            ))}
          </section>
        )
      })()}

      <section aria-label="Resumo">
        <div className="adm-numeros">
          <div className="adm-num"><b>{r.cadastros}</b><span>cadastros no total</span></div>
          <div className="adm-num"><b>{r.emTeste}</b><span>em teste grátis</span></div>
          <div className="adm-num"><b>{r.semUso}</b><span>cadastraram e não usaram</span></div>
          <div className="adm-num"><b>{r.semAtividade72h}</b><span>com filho e sem atividade há mais de 72h</span></div>
          <div className="adm-num"><b>{r.contratadas}</b><span>assinaturas contratadas</span></div>
          <div className="adm-num"><b>{r.assinantes}</b><span>assinantes pagantes</span></div>
          <div className="adm-num">
            <b className="adm-par"><span>{r.pagantesBasico}<small>Básico</small></span><span>{r.pagantesFamilia}<small>Família</small></span><span>{r.pagantesPlus}<small>Plus</small></span></b>
            <span>pagantes por plano</span>
          </div>
          <div className="adm-num"><b>{r.gratuito}</b><span>no plano gratuito (modelo antigo)</span></div>
          <div className="adm-num"><b>{r.interrompidos + r.cartaoRecusado + r.pausadas}</b><span>cadastro sem cartão, cartão recusado ou pausadas</span></div>
          <div className="adm-num adm-cortesia"><b>{r.cortesia}</b><span>contas cortesia (administradores)</span></div>
          <div className="adm-num"><b>{r.cancelaram}</b><span>cancelaram</span></div>
          <div className="adm-num adm-destaque"><b>{reais(r.receitaMensalCentavos)}</b><span>receita mensal recorrente</span></div>
        </div>
        {outros.length > 0 && <p className="adm-ver">O total de cadastros inclui também {outros.join(', ')}.</p>}
      </section>

      <section className="adm-cartao">
        <div className="adm-cab"><h2>Aviso de fim do teste</h2><small>WhatsApp com botão de assinatura + e-mail</small></div>
        <p className="adm-ver" style={{ marginTop: 0, marginBottom: 12 }}>Sai sozinho às 11h. Modelo antigo (sem cartão): faltando 3 dias e na véspera, para quem ainda não assinou. Modelo com cartão: faltando 7 dias (só e-mail), 3 dias e na véspera da primeira cobrança. O botão abaixo manda para você o aviso exatamente como o cliente recebe, simulando um teste que termina em 3 dias.</p>
        <div className="adm-duas" style={{ marginBottom: 14 }}>
          {([
            ['E-mail', [['enviados', p.funilAviso.email.enviados], ['abriram', p.funilAviso.email.abertos], ['clicaram no botão', p.funilAviso.email.clicaram], ['assinaram pelo e-mail', p.funilAviso.email.assinaram]]],
            ['WhatsApp', [['enviados', p.funilAviso.whatsapp.enviados], ['entregues', p.funilAviso.whatsapp.entregues], ['leram', p.funilAviso.whatsapp.lidos], ['assinaram pelo WhatsApp', p.funilAviso.whatsapp.assinaram]]],
          ] as [string, [string, number][]][]).map(([canal, etapas]) => (
            <div key={canal}>
              <p style={{ fontWeight: 700, margin: '0 0 6px' }}>{canal}</p>
              <div className="adm-funil">
                {etapas.map(([rotulo, n]) => (
                  <div className="adm-f" key={rotulo}>
                    <span>{rotulo}</span>
                    <span className="adm-b"><i style={{ width: `${Math.min(100, pct(n, etapas[0][1]))}%` }} /></span>
                    <b>{n}</b>
                  </div>
                ))}
              </div>
            </div>
          ))}
        </div>
        {p.avisosFimTeste.length === 0 ? <p className="adm-vazio">Nenhum aviso enviado ainda.</p> : (
          <div className="adm-rolar">
            <table>
              <thead><tr><th>Quem</th><th>Aviso</th><th>Enviado em</th><th>WhatsApp</th><th>E-mail</th><th>Assinou?</th></tr></thead>
              <tbody>
                {p.avisosFimTeste.map(i => (
                  <tr key={i.email + i.etapa}>
                    <td className="adm-quem"><b>{i.nome || '—'}</b><span>{i.email}</span></td>
                    <td className="adm-nq">{i.etapa}</td>
                    <td className="adm-nq">{data(i.enviadoEm)}</td>
                    <td className="adm-nq"><span className={`adm-p ${i.whatsapp === 'lido' ? 'adm-ok' : i.whatsapp === 'falhou' ? 'adm-amb' : 'adm-cin'}`}>{i.whatsapp}</span></td>
                    <td className="adm-nq"><span className={`adm-p ${i.emailStatus === 'clicou' ? 'adm-ok' : i.emailStatus === 'aberto' ? 'adm-az' : 'adm-cin'}`}>{i.emailStatus}</span></td>
                    <td className="adm-nq">{i.assinou ? <span className="adm-p adm-ok">sim · {i.assinou}</span> : 'não'}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
        <p className="adm-ver">E-mail: &quot;aberto&quot; vem de uma imagem invisível e é tendência, não número exato (o Mail do iPhone abre sozinho; outros programas bloqueiam imagens). &quot;Clicou&quot; é confiável. WhatsApp: &quot;entregue&quot; e &quot;lido&quot; vêm da Meta (lido só aparece para quem não desligou a confirmação de leitura); o clique no botão do WhatsApp não é medido por pessoa, só a assinatura que veio dele.</p>
        <div style={{ marginTop: 14 }}><TesteAvisoBotao /></div>
      </section>

      <section className="adm-cartao">
        <div className="adm-cab">
          <h2>Precisam de atenção</h2>
          <small>modelo com cartão · {r.interrompidos} sem cartão · {r.cartaoRecusado} com cartão recusado · {r.pausadas} {r.pausadas === 1 ? 'pausada' : 'pausadas'}</small>
        </div>
        {p.modeloNovo.length === 0 ? <p className="adm-vazio">Ninguém nessas situações.</p> : (
          <div className="adm-rolar">
            <table>
              <thead><tr><th>Quem</th><th>Celular</th><th>Situação</th><th>Detalhe</th><th>Desde</th></tr></thead>
              <tbody>
                {p.modeloNovo.map(l => (
                  <tr key={l.email + l.situacao}>
                    <td className="adm-quem"><b>{l.nome || '—'}</b><span>{l.email}</span></td>
                    <td className="adm-nq">{l.celular ? formatPhoneBR(l.celular) : '—'}</td>
                    <td className="adm-nq"><span className={`adm-p ${l.situacao === 'Cartão recusado' ? 'adm-amb' : 'adm-cin'}`}>{l.situacao}</span></td>
                    <td>{l.detalhe}</td>
                    <td className="adm-nq">{data(l.desde)}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
        <p className="adm-ver">Cadastro não concluído: criou a conta e saiu antes de cadastrar o cartão (recebe um e-mail e um WhatsApp após 24h). Cartão recusado: continua usando por 7 dias e recebe avisos no dia e no 5º dia. Pausada: só visualiza; os dados são apagados 90 dias depois da pausa, com e-mail 30 e 7 dias antes.</p>
      </section>

      <section className="adm-cartao">
        <div className="adm-cab"><h2>Funil</h2><small>dos cadastros até a assinatura</small></div>
        <div className="adm-funil">
          {etapas.map(([rotulo, n, cor]) => (
            <div className="adm-f" key={rotulo}>
              <span>{rotulo}</span>
              <span className="adm-b"><i style={{ width: `${Math.min(100, pct(n, p.funil.criaram))}%`, ...(cor ? { background: cor } : {}) }} /></span>
              <span className="adm-v">{n}</span>
            </div>
          ))}
        </div>
        <div className="adm-funil adm-fora">
          <div className="adm-f">
            <span>Contas cortesia (administradores)</span>
            <span className="adm-b"><i style={{ width: `${Math.min(100, pct(r.cortesia, p.funil.criaram))}%`, background: '#5B8DEF' }} /></span>
            <span className="adm-v">{r.cortesia}</span>
          </div>
        </div>
        <p className="adm-ver">As contas cortesia têm acesso completo sem pagar: entram em &quot;Criaram conta&quot;, mas não aparecem como gratuitas nem como pagantes.</p>
        <p className="adm-ver" style={{ marginTop: 4 }}>&quot;Assinaram&quot; conta quem assina hoje e quem cancelou depois. &quot;Cancelaram&quot; são os que assinaram e hoje não pagam mais.</p>
      </section>

      <div className="adm-duas">
        <section className="adm-cartao">
          <div className="adm-cab"><h2>Depois dos 14 dias de teste</h2></div>
          <div className="adm-rolar">
            <table style={{ minWidth: 280 }}>
              <tbody>
                <tr><td>Cancelaram a conta ainda nos 14 dias de teste</td><td className="adm-n"><b>{rt.excluiuNoTeste}</b></td></tr>
                <tr><td>Passaram dos 14 dias e estão no gratuito</td><td className="adm-n"><b>{rt.ficouGratis}</b></td></tr>
                <tr><td>Passaram dos 14 dias e pagam um plano hoje</td><td className="adm-n"><b>{rt.pagandoApos}</b></td></tr>
                <tr><td>Cancelaram a assinatura depois dos 14 dias</td><td className="adm-n"><b>{rt.cancelouApos}</b></td></tr>
                <tr><td>Cancelaram a conta depois dos 14 dias</td><td className="adm-n"><b>{rt.excluiuApos}</b></td></tr>
              </tbody>
            </table>
          </div>
          <p className="adm-ver">Os 14 dias contam da criação da conta. Cada pessoa entra em um grupo só. &quot;Cancelaram a conta&quot; são as que excluíram a conta: os dados são apagados e fica só esta contagem, sem identificar ninguém. Ficam de fora quem ainda está no teste, contas cortesia, convidados e cadastros antigos não concluídos.</p>
        </section>

        <section className="adm-cartao">
          <div className="adm-cab"><h2>Tempo de base</h2><small>há quanto tempo estão conosco</small></div>
          <div className="adm-rolar">
            <table style={{ minWidth: 280 }}>
              <thead><tr><th>Faixa</th><th className="adm-n">Cadastros</th><th className="adm-n">Pagantes</th></tr></thead>
              <tbody>
                {p.tempoDeBase.map(t => (
                  <tr key={t.faixa}><td>{t.faixa}</td><td className="adm-n">{t.cadastros}</td><td className="adm-n">{t.pagantes}</td></tr>
                ))}
              </tbody>
            </table>
          </div>
          <p className="adm-ver">Cadastros contam da criação da conta (sem convidados). Pagantes contam do início da assinatura atual.</p>
        </section>
      </div>

      <section className="adm-cartao">
        <div className="adm-cab">
          <h2>Em teste grátis</h2>
          <small>{r.emTeste} {r.emTeste === 1 ? 'pessoa' : 'pessoas'} · quem expira antes aparece primeiro</small>
        </div>
        {p.emTeste.length === 0 ? <p className="adm-vazio">Ninguém em teste grátis no momento.</p> : (
          <div className="adm-rolar">
            <table>
              <thead><tr><th>Quem</th><th>Celular</th><th>Teste termina</th><th>Origem</th><th>Uso até agora</th><th>Último acesso</th></tr></thead>
              <tbody>
                {p.emTeste.map(t => (
                  <tr key={t.email}>
                    <td className="adm-quem">
                      <b>{t.nome}</b><span>{t.email}</span>
                      {t.deixouCartao && <span className="adm-p adm-az" style={{ marginTop: 4 }}>já deixou o cartão</span>}
                      {t.cancelouAssinatura && <span className="adm-p adm-amb" style={{ marginTop: 4 }}>assinou e cancelou</span>}
                    </td>
                    <td className="adm-nq">{t.celular ? formatPhoneBR(t.celular) : '—'}</td>
                    <td>
                      <span className={`adm-p ${t.diasRestantes <= 2 ? 'adm-verm' : t.diasRestantes <= 6 ? 'adm-amb' : 'adm-ok'}`}>{quando(t.diasRestantes)}</span>
                      <span className="adm-data">{data(t.fimDoTeste)}</span>
                    </td>
                    <td>{t.origem}</td>
                    <td className="adm-uso">{uso(t.filhos, t.atividades)}</td>
                    <td className="adm-nq">{haQuanto(t.ultimoAcesso)}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </section>

      <section className="adm-cartao">
        <div className="adm-cab">
          <h2>Cadastraram e não usaram</h2>
          <small>{r.semUso} {r.semUso === 1 ? 'conta' : 'contas'} sem nenhum filho cadastrado · mais recentes primeiro</small>
        </div>
        {p.semUso.length === 0 ? <p className="adm-vazio">Todo mundo que criou conta já cadastrou um filho.</p> : (
          <div className="adm-rolar">
            <table>
              <thead><tr><th>Quem</th><th>Celular</th><th>Conta criada</th><th>Teste termina</th><th>Último acesso</th><th>Lembrete por e-mail</th></tr></thead>
              <tbody>
                {p.semUso.map(i => (
                  <tr key={i.email}>
                    <td className="adm-quem">
                      <b>{i.nome || '—'}</b><span>{i.email}</span>
                      {!i.emailConfirmado
                        ? <span className="adm-p adm-cin" style={{ marginTop: 4 }}>e-mail não confirmado</span>
                        : !i.cadastroConcluido && <span className="adm-p adm-cin" style={{ marginTop: 4 }}>cadastro antigo, não concluído</span>}
                    </td>
                    <td className="adm-nq">{i.celular ? formatPhoneBR(i.celular) : '—'}</td>
                    <td className="adm-nq">{data(i.criadoEm)}<span className="adm-data">{haQuanto(i.criadoEm)}</span></td>
                    <td className="adm-nq">{i.fimDoTeste ? data(i.fimDoTeste) : 'já terminou'}</td>
                    <td className="adm-nq">{haQuanto(i.ultimoAcesso)}</td>
                    <td className="adm-nq">
                      {i.lembreteEm
                        ? <span className="adm-p adm-ok">enviado em {data(i.lembreteEm)}</span>
                        : <span className="adm-p adm-cin">{i.emailConfirmado && i.fimDoTeste ? 'ainda não enviado' : 'não será enviado'}</span>}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
        <p className="adm-ver">Sem filho cadastrado o app fica vazio, então é o sinal de que a pessoa ainda não começou. O lembrete sai uma única vez, por volta das 10h, para quem criou a conta há mais de 24 horas, confirmou o e-mail e ainda está no teste grátis. Quem está no teste aparece também em &quot;Em teste grátis&quot;. Esta lista é só de usuários principais: a rede de apoio (convidados) aparece no bloco abaixo, e contas cortesia ficam de fora.</p>
      </section>

      <section className="adm-cartao">
        <div className="adm-cab">
          <h2>Rede de apoio</h2>
          <small>{p.redeApoio.length} {p.redeApoio.length === 1 ? 'pessoa convidada' : 'pessoas convidadas'} por um usuário principal · mais recentes primeiro</small>
        </div>
        {p.redeApoio.length === 0 ? <p className="adm-vazio">Ninguém entrou por convite ainda.</p> : (
          <div className="adm-rolar">
            <table>
              <thead><tr><th>Quem</th><th>Celular</th><th>Convidado por</th><th>Acesso</th><th>Entrou em</th><th>Último acesso</th></tr></thead>
              <tbody>
                {p.redeApoio.map(i => (
                  <tr key={i.email}>
                    <td className="adm-quem"><b>{i.nome || '—'}</b><span>{i.email}</span><span className="adm-p adm-cin" style={{ marginTop: 4 }}>rede de apoio</span></td>
                    <td className="adm-nq">{i.celular ? formatPhoneBR(i.celular) : '—'}</td>
                    <td>{i.convidadoPor}</td>
                    <td className="adm-nq">{i.acesso}</td>
                    <td className="adm-nq">{i.entrouEm ? data(i.entrouEm) : '—'}</td>
                    <td className="adm-nq">{haQuanto(i.ultimoAcesso)}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
        <p className="adm-ver">Quem entrou por convite usa a agenda e os filhos da família de quem convidou, e herda o plano dela. Por isso não entra em &quot;Em teste grátis&quot;, &quot;Cadastraram e não usaram&quot;, origem nem no funil de assinatura: essas listas são só de usuários principais. Quem foi convidado mas cadastrou filho próprio conta como usuário principal.</p>
      </section>

      <section className="adm-cartao">
        <div className="adm-cab">
          <h2>Cadastraram filho e não lançaram atividade</h2>
          <small>{p.semAtividade.length} {p.semAtividade.length === 1 ? 'conta' : 'contas'} · {r.semAtividade72h} há mais de 72 horas · as mais antigas primeiro</small>
        </div>
        {p.semAtividade.length === 0 ? <p className="adm-vazio">Toda conta com filho cadastrado já tem pelo menos uma atividade.</p> : (
          <div className="adm-rolar">
            <table>
              <thead><tr><th>Quem</th><th>Celular</th><th>Filho cadastrado</th><th>Sem atividade</th><th>Teste termina</th><th>Último acesso</th></tr></thead>
              <tbody>
                {p.semAtividade.map(i => (
                  <tr key={i.email}>
                    <td className="adm-quem"><b>{i.nome || '—'}</b><span>{i.email}</span></td>
                    <td className="adm-nq">{i.celular ? formatPhoneBR(i.celular) : '—'}</td>
                    <td className="adm-nq">{data(i.filhoEm)}<span className="adm-data">{haQuanto(i.filhoEm)}</span></td>
                    <td className="adm-nq"><span className={`adm-p ${i.passou72h ? 'adm-amb' : 'adm-cin'}`}>{i.passou72h ? 'há mais de 72h' : 'menos de 72h'}</span></td>
                    <td className="adm-nq">{i.fimDoTeste ? data(i.fimDoTeste) : '—'}</td>
                    <td className="adm-nq">{haQuanto(i.ultimoAcesso)}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
        <p className="adm-ver">As 72 horas contam do cadastro do primeiro filho. Atividade aqui inclui lembrete. Essas contas recebem o resumo diário no WhatsApp com a orientação de como começar. Convidados por link e contas cortesia ficam de fora.</p>
      </section>

      <section className="adm-cartao">
        <div className="adm-cab">
          <h2>Assinantes</h2>
          <small>
            {r.contratadas} {r.contratadas === 1 ? 'assinatura contratada' : 'assinaturas contratadas'} · {r.assinantes} {r.assinantes === 1 ? 'pagante' : 'pagantes'}
            {r.aguardandoCobranca > 0 && <> · {r.aguardandoCobranca} aguardando a 1ª cobrança (receita prevista de {reais(r.receitaPrevistaCentavos)} por mês)</>}
          </small>
        </div>
        {p.assinantes.length === 0 ? <p className="adm-vazio">Nenhuma assinatura contratada ainda.</p> : (
          <div className="adm-rolar">
            <table>
              <thead><tr><th>Quem</th><th>Plano</th><th>Período</th><th className="adm-n">Valor</th><th>Próxima cobrança</th><th>Contratada em</th><th>Assinou por</th></tr></thead>
              <tbody>
                {p.assinantes.map(a => (
                  <tr key={a.email + a.desde}>
                    <td className="adm-quem">
                      <b>{a.nome}</b><span>{a.email}</span>
                      {a.cancelaNoFim && <span className="adm-p adm-amb" style={{ marginTop: 4 }}>cancela ao fim do período</span>}
                      {a.aguardandoPrimeiraCobranca && <span className="adm-p adm-az" style={{ marginTop: 4 }}>no teste grátis, ainda não cobrada</span>}
                    </td>
                    <td>{a.plano} {a.lancamento && <span className="adm-p adm-cor">lançamento</span>}</td>
                    <td>{a.periodo}</td>
                    <td className="adm-n">
                      {reais(a.centavos)}
                      {a.aguardandoPrimeiraCobranca && <span className="adm-data">receita prevista</span>}
                    </td>
                    <td className="adm-nq">
                      {data(a.proximaCobranca)}
                      {a.aguardandoPrimeiraCobranca && a.proximaCobranca && <span className="adm-data">1ª cobrança</span>}
                    </td>
                    <td className="adm-nq">{data(a.desde)}</td>
                    <td className="adm-nq">{a.origem ?? <span className="adm-p adm-cin">não registrada</span>}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
        <p className="adm-ver">&quot;Assinou por&quot; mostra de onde veio o clique em assinar: a tela Planos do app, o botão da mensagem de WhatsApp ou o botão do e-mail de fim do teste. Assinaturas feitas antes de 16/10/2026 não têm esse registro.</p>
      </section>

      <section className="adm-cartao">
        <div className="adm-cab">
          <h2>Abriram o pagamento e não concluíram</h2>
          <small>{p.pagamentoNaoConcluido.length} {p.pagamentoNaoConcluido.length === 1 ? 'pessoa' : 'pessoas'} nos últimos 30 dias · mais recentes primeiro</small>
        </div>
        {p.pagamentoNaoConcluido.length === 0 ? <p className="adm-vazio">Ninguém desistiu na tela de pagamento.</p> : (
          <div className="adm-rolar">
            <table>
              <thead><tr><th>Quem</th><th>Celular</th><th>Plano escolhido</th><th>Abriu o pagamento</th><th>Veio por</th><th>Situação hoje</th></tr></thead>
              <tbody>
                {p.pagamentoNaoConcluido.map(i => (
                  <tr key={i.email}>
                    <td className="adm-quem"><b>{i.nome || '—'}</b><span>{i.email}</span></td>
                    <td className="adm-nq">{i.celular ? formatPhoneBR(i.celular) : '—'}</td>
                    <td className="adm-nq">{i.plano} {i.periodo.toLowerCase()}</td>
                    <td className="adm-nq">{data(i.abertoEm)}<span className="adm-data">{haQuanto(i.abertoEm)}</span></td>
                    <td className="adm-nq">{i.origem ?? '—'}</td>
                    <td className="adm-nq">{i.situacao}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
        <p className="adm-ver">Clicou em assinar, chegou à tela de pagamento do Stripe e saiu sem pôr o cartão — e não assinou depois. Quem ainda está no teste grátis continua nele até o fim; a desistência não muda nada na conta.</p>
      </section>

      <div className="adm-duas">
        <section className="adm-cartao">
          <div className="adm-cab"><h2>Origem dos clientes</h2></div>
          <div className="adm-rolar">
            <table style={{ minWidth: 300 }}>
              <thead><tr><th>Como conheceu</th><th className="adm-n">Cadastros</th><th className="adm-n">Assinaram</th><th className="adm-n">Taxa</th></tr></thead>
              <tbody>
                {p.origem.map(o => (
                  <tr key={o.origem}><td>{o.origem}</td><td className="adm-n">{o.cadastros}</td><td className="adm-n">{o.assinaram}</td><td className="adm-n">{pct(o.assinaram, o.cadastros)}%</td></tr>
                ))}
              </tbody>
            </table>
          </div>
          {p.campanhas.length > 0 && (
            <div className="adm-rolar" style={{ marginTop: 14 }}>
              <table style={{ minWidth: 300 }}>
                <thead><tr><th>Link de campanha</th><th className="adm-n">Cadastros</th><th className="adm-n">Assinaram</th><th className="adm-n">Taxa</th></tr></thead>
                <tbody>
                  {p.campanhas.map(o => (
                    <tr key={o.origem}><td>{o.origem}</td><td className="adm-n">{o.cadastros}</td><td className="adm-n">{o.assinaram}</td><td className="adm-n">{pct(o.assinaram, o.cadastros)}%</td></tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
          <p className="adm-ver">Origem é a resposta dada no cadastro; convidados por link não entram. Os links de campanha aparecem quando alguém chega por um endereço marcado.</p>
        </section>

        <section className="adm-cartao">
          <div className="adm-cab"><h2>Cancelamentos</h2><small>{p.cancelamentos.length} no total</small></div>
          {p.cancelamentos.length === 0 ? <p className="adm-vazio">Nenhum cancelamento.</p> : p.cancelamentos.map((c, i) => (
            <div className="adm-motivo" key={c.nome + c.canceladoEm + i}>
              <b>{c.nome}</b> <span className="adm-p adm-cin">{c.plano}</span>{' '}
              {c.reembolsado && <span className="adm-p adm-ok">reembolsado</span>}
              {c.noTeste && <span className="adm-p adm-az">no teste, sem cobrança</span>}
              <span className="adm-linha2">
                cancelou em {data(c.canceladoEm)} · assinou por {c.dias} {c.dias === 1 ? 'dia' : 'dias'}
                {c.motivo && <> · motivo: {c.motivo}</>}
              </span>
              {c.comentario && <q>{c.comentario}</q>}
              <Contato celular={c.celular} email={c.email} />
            </div>
          ))}
        </section>
      </div>

      <p className="adm-pe">O painel mostra dados de cadastro, de assinatura e contagens de uso. Nunca o conteúdo: nomes dos filhos, agenda e documentos do cofre dos clientes ficam de fora.</p>
    </div>
  )
}

const CSS = `
.adm{max-width:960px;margin:0 auto;padding:24px 16px 40px;display:flex;flex-direction:column;gap:22px;color:#1A2B1C;font-size:14.5px;line-height:1.5;min-width:0}
.adm h1{font-family:var(--font-lora),Georgia,serif;font-weight:700;font-size:30px;line-height:1.1;margin:0}
.adm h2{font-family:var(--font-lora),Georgia,serif;font-weight:600;font-size:19px;margin:0}
.adm-olho{font-size:11px;font-weight:700;letter-spacing:.15em;text-transform:uppercase;color:#3D6641;margin:0 0 2px}
.adm-sub{color:rgba(26,43,28,.42);margin:4px 0 0;font-size:13.5px}
.adm-aviso{margin:0;background:rgba(245,158,11,.14);color:#92400E;border-radius:12px;padding:10px 14px;font-size:13.5px;font-weight:500}
.adm-cab{display:flex;align-items:baseline;gap:10px;flex-wrap:wrap;margin-bottom:10px}
.adm-cab small{font-size:12.5px;color:rgba(26,43,28,.42)}
.adm-cartao{background:#fff;border:1px solid rgba(61,102,65,.18);border-radius:16px;box-shadow:0 1px 2px rgba(30,51,32,.05),0 8px 22px rgba(30,51,32,.07);padding:16px 18px;min-width:0}
.adm-numeros{display:grid;grid-template-columns:repeat(auto-fit,minmax(138px,1fr));gap:10px}
.adm-num{background:#fff;border:1px solid rgba(61,102,65,.18);border-radius:14px;box-shadow:0 1px 2px rgba(30,51,32,.05),0 8px 22px rgba(30,51,32,.07);padding:13px 15px}
.adm-num b{display:block;font-family:var(--font-lora),Georgia,serif;font-size:28px;line-height:1.05;font-variant-numeric:tabular-nums}
.adm-num b small{font-size:15px;color:rgba(26,43,28,.42)}
.adm-cortesia{border-style:dashed;border-color:rgba(91,141,239,.55);background:#F4F7FF}
.adm-fora{margin-top:10px;padding-top:10px;border-top:1px dashed rgba(61,102,65,.25)}
.adm-num b.adm-par{display:flex;flex-wrap:wrap;gap:4px 14px}
.adm-num b.adm-par span{display:flex;align-items:baseline;gap:5px;font-size:28px;color:inherit}
.adm-num b.adm-par small{font-family:var(--font-dm),system-ui,sans-serif;font-size:12.5px;font-weight:500}
.adm-num span{font-size:12.5px;color:rgba(26,43,28,.62)}
.adm-destaque{background:#14463A;border-color:#14463A;color:#fff}
.adm-destaque span{color:#C9DDD6}
.adm-funil{display:grid;gap:8px;margin-top:4px}
.adm-f{display:grid;grid-template-columns:170px 1fr 44px;gap:10px;align-items:center;font-size:13.5px}
.adm-b{height:22px;border-radius:7px;background:#F1EADB;overflow:hidden;display:block}
.adm-b i{display:block;height:100%;border-radius:7px;background:#3D6641}
.adm-v{font-variant-numeric:tabular-nums;font-weight:700;text-align:right}
.adm-rolar{overflow-x:auto;margin:0 -4px;padding:0 4px}
.adm table{border-collapse:collapse;width:100%;min-width:640px;font-size:13.5px}
.adm th{text-align:left;font-size:11px;font-weight:700;letter-spacing:.07em;text-transform:uppercase;color:rgba(26,43,28,.42);padding:6px 10px 8px;border-bottom:1.5px solid rgba(61,102,65,.18);white-space:nowrap}
.adm td{padding:10px;border-bottom:1px solid rgba(61,102,65,.18);vertical-align:top}
.adm tr:last-child td{border-bottom:0}
.adm td.adm-n,.adm th.adm-n{text-align:right;font-variant-numeric:tabular-nums;white-space:nowrap}
.adm-nq{white-space:nowrap}
.adm-quem b{display:block;font-weight:700}
.adm-quem span{font-size:12.5px;color:rgba(26,43,28,.42)}
.adm-p{display:inline-block;font-size:11.5px;font-weight:700;padding:2px 9px;border-radius:99px;white-space:nowrap}
.adm-quem .adm-p{display:table}
.adm-verm{background:rgba(220,38,38,.10);color:#C0302B!important}
.adm-amb{background:rgba(245,158,11,.14);color:#B45309!important}
.adm-ok{background:rgba(47,107,79,.12);color:#2F6B4F!important}
.adm-cor{background:rgba(255,107,92,.12);color:#B5432A!important}
.adm-az{background:#E3ECFF;color:#2F5FC4!important}
.adm-cin{background:#F1EADB;color:rgba(26,43,28,.62)!important}
.adm-data{display:block;font-size:12px;color:rgba(26,43,28,.42);margin-top:3px}
.adm-uso{font-size:12.5px;color:rgba(26,43,28,.62);white-space:nowrap}
.adm-ver{font-size:12.5px;color:rgba(26,43,28,.42);margin:10px 2px 0}
.adm-vazio{font-size:13.5px;color:rgba(26,43,28,.55);margin:4px 0 0}
.adm-duas{display:grid;grid-template-columns:repeat(auto-fit,minmax(300px,1fr));gap:22px}
.adm-alerta{background:#FFF1EC;border:1px solid #F4B9A6;border-radius:16px;padding:14px 16px}
.adm-alerta h2{font-size:15px;margin:0 0 6px;color:#A33A1F}
.adm-alerta-linha{padding:6px 0;border-top:1px solid rgba(163,58,31,.15)}
.adm-alerta-linha:first-of-type{border-top:0}
.adm-alerta-linha q{display:block;font-size:13.5px;color:rgba(26,43,28,.62);margin-top:2px;quotes:"“" "”"}
.adm-wa{display:inline-block;margin-top:4px;font-size:12.5px;font-weight:700;color:#128C4A;text-decoration:none;border-bottom:1px solid rgba(18,140,74,.35)}
.adm-motivo{padding:11px 0;border-bottom:1px solid rgba(61,102,65,.18)}
.adm-motivo:last-child{border-bottom:0;padding-bottom:0}
.adm-motivo:first-of-type{padding-top:0}
.adm-linha2{display:block;font-size:12.5px;color:rgba(26,43,28,.42);margin-top:2px}
.adm-motivo q{display:block;font-size:13.5px;color:rgba(26,43,28,.62);margin-top:3px;quotes:"“" "”"}
.adm-pe{font-size:12.5px;color:rgba(26,43,28,.42);border-top:1px solid rgba(61,102,65,.18);padding-top:14px;margin:0}
@media (max-width:640px){.adm-f{grid-template-columns:118px 1fr 36px}}
`
