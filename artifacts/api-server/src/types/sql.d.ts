// Migration files are bundled as text (see loader in build.mjs).
declare module "*.sql" {
  const sql: string;
  export default sql;
}

declare module "*.json" {
  const value: any;
  export default value;
}
