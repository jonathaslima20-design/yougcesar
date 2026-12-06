// Liga o acesso por código de 6 dígitos enviado por e-mail (compra sem senha
// para quem volta, "Esqueci minha senha", "Entrar com código").
//
// Fica desligado até o projeto Supabase ter um SMTP próprio (Resend) e os
// modelos "Magic Link" e "Confirm signup" incluírem {{ .Token }}. Sem SMTP
// próprio o Supabase só entrega e-mail para membros da equipe do projeto, com
// limite de poucos envios por hora: o comprador nunca receberia o código.
//
// Com a chave desligada: o checkout ainda cria a conta sem senha para quem é
// novo; quem já tem conta entra com a senha; o link "Esqueci minha senha" e o
// "Entrar com código" não aparecem.
export const BUYER_EMAIL_CODE_ENABLED = false;
