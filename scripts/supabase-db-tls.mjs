// Match the application worker's verified TLS configuration.
export function databaseOptions(connectionString) {
  const url=new URL(connectionString);
  if(url.hostname==='localhost'||url.hostname==='127.0.0.1')return {connectionString};
  for(const key of ['ssl','sslmode','sslcert','sslkey','sslrootcert','uselibpqcompat'])url.searchParams.delete(key);
  return {connectionString:url.toString(),ssl:{rejectUnauthorized:true,
    ...(process.env.SUPABASE_DB_CA?{ca:process.env.SUPABASE_DB_CA}:{})}};
}
