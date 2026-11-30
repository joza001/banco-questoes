/**
 * config.js — única coisa que você precisa editar para ligar a sincronização.
 *
 * COMO PREENCHER
 * 1. Crie um projeto grátis em https://supabase.com
 * 2. No painel: SQL Editor -> New query -> cole o conteúdo de `supabase.sql` -> Run.
 *    (cria a tabela `respostas` e as políticas RLS: cada usuário só vê/grava as próprias respostas)
 * 3. No painel: Project Settings -> API
 *      - "Project URL"            -> cole em SUPABASE_URL
 *      - "anon" / "public" key    -> cole em SUPABASE_ANON_KEY
 * 4. No painel: Authentication -> URL Configuration
 *      - Site URL: https://SEU-USUARIO.github.io/NOME-DO-REPOSITORIO/
 *      - Redirect URLs: adicione a mesma URL (e http://localhost:8000 para testes locais)
 * 5. (Opcional) Authentication -> Providers -> Email: desative "Confirm email" se
 *    quiser entrar logo após criar a conta.
 *
 * SEGURANÇA
 * A chave "anon" é pública por natureza e pode ficar no GitHub Pages: quem protege
 * os dados são as políticas RLS do `supabase.sql`. NUNCA cole aqui a chave
 * "service_role".
 *
 * Deixe os dois campos vazios para usar o app apenas com o localStorage
 * (o progresso fica só neste navegador).
 */
window.APP_CONFIG = {
  SUPABASE_URL: "https://dhjueenryqsgvnvpsmvb.supabase.co",
  SUPABASE_ANON_KEY: "eyJhbGciOiJIUzI1NiIsInR5cCI6IkpXVCJ9.eyJpc3MiOiJzdXBhYmFzZSIsInJlZiI6ImRoanVlZW5yeXFzZ3ZudnBzbXZiIiwicm9sZSI6ImFub24iLCJpYXQiOjE3OTYwNjAyNTYsImV4cCI6MjExMTYzNjI1Nn0.86K80WO2w93GX4nXJdJ7eQfua1zA-HoE2sBebK0CYSU",
};
