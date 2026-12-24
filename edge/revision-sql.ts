// Each trigger is a single D1 prepared statement, including its internal semicolons.
export function revisionStatements(sql:string){
  return sql.split(/^-- statement\s*$/m).map(s=>s.replace(/^--.*$/gm,'').trim()).filter(Boolean)
}
