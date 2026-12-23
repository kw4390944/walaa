// A stand-in for Supabase (sign-in and database calls) over a local Postgres, for tests only.
const http = require('node:http'), { Pool } = require('pg');
// Connects with the usual PGHOST / PGPORT / PGUSER / PGPASSWORD settings
const db = new Pool({ database: process.env.DB });
const b = o => Buffer.from(JSON.stringify(o)).toString('base64url');
const usr = u => ({ id: u.id, aud: 'authenticated', role: 'authenticated', email: u.email, email_confirmed_at: u.email_confirmed_at, app_metadata: u.raw_app_meta_data, user_metadata: u.raw_user_meta_data, identities: [{}], factors: u.factors || [], created_at: u.created_at });
const crypto = require('crypto');
// Authenticator app: the same 6 digits Google Authenticator would show
const B32 = 'ABCDEFGHIJKLMNOPQRSTUVWXYZ234567';
const totp = (secret, at = Date.now()) => { let bits = ''; for (const c of secret) bits += B32.indexOf(c).toString(2).padStart(5, '0'); const key = Buffer.from(bits.match(/.{8}/g).map(x => parseInt(x, 2))); const t = Buffer.alloc(8); t.writeBigUInt64BE(BigInt(Math.floor(at / 30000))); const h = crypto.createHmac('sha1', key).update(t).digest(), o = h[19] & 15; return String((h.readUInt32BE(o) & 0x7fffffff) % 1e6).padStart(6, '0'); };
const full = async id => { const x = await db.query('select * from auth.users where id=$1', [id]); if (!x.rows[0]) return null; const f = await db.query('select id, friendly_name, factor_type, status, created_at, updated_at from auth.mfa_factors where user_id=$1 order by created_at', [id]); return { ...x.rows[0], factors: f.rows }; };
const aalOf = a => { try { return JSON.parse(Buffer.from(a.split('.')[1], 'base64url')).aal || 'aal1'; } catch { return 'aal1'; } };
const sess = (u, aal = 'aal1') => { const exp = Math.floor(Date.now() / 1000) + 3600; return { access_token: b({ alg: 'HS256', typ: 'JWT' }) + '.' + b({ sub: u.id, exp, role: 'authenticated', aal }) + '.x', token_type: 'bearer', expires_in: 3600, expires_at: exp, refresh_token: (aal == 'aal2' ? 'R' : 'r') + u.id, user: usr(u) }; };
const uidOf = a => { try { return JSON.parse(Buffer.from(a.split('.')[1], 'base64url')).sub || null; } catch { return null; } };
let bytes = {}, n = {};
http.createServer(async (q, r) => {
  let d = ''; for await (const c of q) d += c;
  const u = new URL(q.url, 'http://x');
  const H = { 'access-control-allow-origin': '*', 'access-control-allow-headers': '*', 'access-control-allow-methods': '*', 'content-type': 'application/json' };
  const out = (s, o) => { const t = JSON.stringify(o ?? null); const k = u.pathname.split('/').pop(); bytes[k] = (bytes[k] || 0) + t.length; n[k] = (n[k] || 0) + 1; r.writeHead(s, H); r.end(t); };
  if (q.method == 'OPTIONS') { H['access-control-allow-headers'] = q.headers['access-control-request-headers'] || '*'; r.writeHead(204, H); return r.end(); }
  if (u.pathname == '/stats') { const o = { n, bytes }; n = {}; bytes = {}; r.writeHead(200, H); return r.end(JSON.stringify(o)); }
  const tok = (q.headers.authorization || '').replace('Bearer ', ''); const uid = uidOf(tok);
  try {
    const j = d ? JSON.parse(d) : {};
    if (u.pathname.startsWith('/auth/v1/token')) {
      const x = u.searchParams.get('grant_type') == 'password'
        ? await db.query('select * from auth.users where email=$1 and encrypted_password=extensions.crypt($2,encrypted_password)', [j.email, j.password])
        : await db.query('select * from auth.users where id=$1', [j.refresh_token.slice(1)]);
      const v = x.rows[0] && await full(x.rows[0].id);
      return v ? out(200, sess(v, /^R/.test(j.refresh_token || '') && v.factors.some(f => f.status == 'verified') ? 'aal2' : 'aal1')) : out(400, { code: 'invalid_credentials', message: 'Invalid login credentials' });
    }
    if (u.pathname == '/auth/v1/user' && q.method == 'GET') return out(200, usr(await full(uid)));
    const fa = u.pathname.match(/^\/auth\/v1\/factors\/?([\w-]*)\/?(challenge|verify)?$/);
    if (fa) {
      const me = await full(uid), on = me.factors.some(f => f.status == 'verified'), two = aalOf(tok) == 'aal2';
      if (q.method == 'POST' && !fa[1]) { if (on && !two) return out(403, { code: 'insufficient_aal', message: 'AAL2 required' }); const secret = [...crypto.randomBytes(32)].map(x => B32[x & 31]).join(''); const x = await db.query('insert into auth.mfa_factors(user_id,friendly_name,secret) values($1,$2,$3) returning id', [uid, j.friendly_name, secret]); return out(200, { id: x.rows[0].id, type: 'totp', friendly_name: j.friendly_name, totp: { qr_code: '<svg/>', secret, uri: `otpauth://totp/${j.issuer}:${encodeURIComponent(me.email)}?algorithm=SHA1&digits=6&issuer=${j.issuer}&period=30&secret=${secret}` } }); }
      const f = (await db.query('select * from auth.mfa_factors where id=$1 and user_id=$2', [fa[1], uid])).rows[0]; if (!f) return out(404, { code: 'mfa_factor_not_found', message: 'no factor' });
      if (fa[2] == 'challenge') return out(200, { id: 'c' + f.id, type: 'totp', expires_at: Math.floor(Date.now() / 1000) + 300 });
      if (fa[2] == 'verify') { if (![0, -30000, 30000].some(d => totp(f.secret, Date.now() + d) == j.code)) return out(422, { code: 'mfa_verification_failed', error_code: 'mfa_verification_failed', message: 'Invalid TOTP code entered' }); await db.query("update auth.mfa_factors set status='verified' where id=$1", [f.id]); return out(200, sess(await full(uid), 'aal2')); }
      if (q.method == 'DELETE') { if (f.status == 'verified' && !two) return out(403, { code: 'insufficient_aal', message: 'AAL2 required' }); await db.query('delete from auth.mfa_factors where id=$1', [f.id]); return out(200, { id: f.id }); }
    }
    if (u.pathname == '/auth/v1/signup') { const x = await db.query("insert into auth.users(email,encrypted_password,raw_user_meta_data,email_confirmed_at) values($1,extensions.crypt($2,extensions.gen_salt('bf',4)),$3,now()) returning *", [j.email, j.password, j.data || {}]); return out(200, sess(x.rows[0])); }
    if (u.pathname == '/auth/v1/user' && q.method == 'PUT') { if (j.password) await db.query("update auth.users set encrypted_password=extensions.crypt($2,extensions.gen_salt('bf',4)) where id=$1", [uid, j.password]); const x = await db.query('select * from auth.users where id=$1', [uid]); return out(200, usr(x.rows[0])); }
    const au = u.pathname.match(/^\/auth\/v1\/admin\/users\/?([\w-]*)$/);
    if (au) {
      if (q.method == 'POST' && (await db.query('select 1 from auth.users where email=$1', [j.email])).rowCount) return out(422, { code: 'email_exists', error_code: 'email_exists', message: 'A user with this email address has already been registered' });
      if (q.method == 'POST') { const x = await db.query("insert into auth.users(email,encrypted_password,raw_user_meta_data,email_confirmed_at) values($1,extensions.crypt($2,extensions.gen_salt('bf',4)),$3,now()) returning id", [j.email, j.password, j.user_metadata || {}]); const y = await db.query('update auth.users set raw_app_meta_data=$2 where id=$1 returning *', [x.rows[0].id, j.app_metadata || {}]); return out(200, usr(y.rows[0])); }
      if (q.method == 'PUT') { if (j.password) await db.query("update auth.users set encrypted_password=extensions.crypt($2,extensions.gen_salt('bf',4)) where id=$1", [au[1], j.password]); if (j.email) await db.query('update auth.users set email=$2 where id=$1', [au[1], j.email]); const x = await db.query('select * from auth.users where id=$1', [au[1]]); return out(200, usr(x.rows[0])); }
      if (q.method == 'DELETE') { await db.query('delete from auth.users where id=$1', [au[1]]); return out(200, {}); }
      const x = await db.query('select * from auth.users where id=$1', [au[1]]); return x.rows[0] ? out(200, usr(x.rows[0])) : out(404, { message: 'not found' });
    }
    if (u.pathname == '/auth/v1/logout') { r.writeHead(204, H); return r.end(); }
    const m = u.pathname.match(/^\/rest\/v1\/rpc\/(\w+)$/);
    if (m) {
      const role = tok == 'service' ? 'service_role' : uid ? 'authenticated' : 'anon';
      const c = await db.connect();
      try {
        await c.query('begin'); await c.query('set local role ' + role); await c.query("select set_config('request.uid',$1,true), set_config('request.jwt.claims',$2,true)", [uid || '', uid ? JSON.stringify({ sub: uid, role, aal: aalOf(tok) }) : '']);
        const ks = Object.keys(j);
        const x = await c.query('select to_jsonb(public.' + m[1] + '(' + ks.map((k, i) => k + ' => $' + (i + 1)).join(',') + ')) as v', ks.map(k => j[k] !== null && typeof j[k] == 'object' && (!Array.isArray(j[k]) || typeof j[k][0] == 'object') ? JSON.stringify(j[k]) : j[k]));
        await c.query('commit'); return out(200, x.rows.length > 1 ? x.rows.map(y => y.v) : x.rows[0] && x.rows[0].v);
      } catch (e) { await c.query('rollback'); console.log(m[1], e.message); return out(400, { message: e.message, code: e.code }); } finally { c.release(); }
    }
    console.log('404', q.method, u.pathname + u.search); out(404, { message: 'no ' + u.pathname });
  } catch (e) { console.log(u.pathname, e.message); out(500, { message: e.message }); }
}).listen(+process.env.PORT);
