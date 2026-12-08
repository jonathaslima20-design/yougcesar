// Liga a liberação por código de e-mail no cadastro do lojista: quando o e-mail
// já tem login no Supabase mas nenhuma conta de loja (um cadastro com Google
// que quebrou no retorno), a pessoa recebe um código de 6 dígitos, confirma que
// é dona do e-mail e termina o cadastro com a senha que digitou.
//
// Fica desligado pelo mesmo motivo do BUYER_EMAIL_CODE_ENABLED: o envio de
// e-mail próprio (Resend, painel Admin > E-mail) está desativado. Sem ele o
// Supabase só entrega e-mail para membros da equipe do projeto, e o lojista
// nunca receberia o código. Com a chave desligada, a tela de cadastro explica o
// caso e oferece tentar o Google de novo no Safari/Chrome ou falar com o suporte.
export const MERCHANT_EMAIL_CODE_ENABLED = false;
