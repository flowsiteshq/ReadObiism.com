import { ensureMarketingLeadSchema } from './marketing-leads.js';

// Meta exports both tab-separated Unicode files and comma-separated CSV.
function records(text) {
  const separator = text.split(/[\r\n]/, 1)[0].includes('\t') ? '\t' : ',';
  const rows = [];
  let row = [], field = '', quoted = false, closed = false;
  for (let i = 0; i <= text.length; i++) {
    const c = text[i];
    if (quoted) {
      if (c === undefined) throw new SyntaxError('An entry has an unclosed quotation mark.');
      if (c !== '"') field += c;
      else if (text[i + 1] === '"') { field += '"'; i++; }
      else { quoted = false; closed = true; }
    } else if (c === separator || c === '\n' || c === '\r' || c === undefined) {
      row.push(field.trim());
      field = ''; closed = false;
      if (c !== separator) {
        if (row.some(Boolean)) rows.push(row);
        if (rows.length > 5001) throw new RangeError('Choose a file with at most 5,000 leads.');
        row = [];
        if (c === '\r' && text[i + 1] === '\n') i++;
      }
    } else if (c === '"' && !field && !closed) quoted = true;
    else if (closed || c === '"') throw new SyntaxError('Invalid quotation marks in the file.');
    else field += c;
  }
  return rows;
}

export function parseMetaLeads(csv, now = new Date().toISOString()) {
  const [header, ...recordsList] = records(csv.replace(/^\uFEFF/, ''));
  const keys = header?.map(key => key.toLowerCase());
  if (!keys?.includes('email') || new Set(keys).size !== keys.length) throw new SyntaxError('Choose a Meta export with an email column and unique column headings.');
  const leads = new Map();
  let invalid = 0, duplicates = 0, skippedPhones = 0;
  for (const fields of recordsList) {
    const get = key => fields[keys.indexOf(key)] || '';
    const email = get('email').toLowerCase();
    if (fields.length !== keys.length || email.length > 254 || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email) || email.endsWith('@phone.obiism.local')) { invalid++; continue; }
    if (leads.has(email)) { duplicates++; continue; }
    const rawPhone = (get('whatsapp_number') || get('phone_number')).replace(/^p:/i, '');
    let phone = rawPhone.replace(/[ ()-]/g, '');
    if (/^0\d{10}$/.test(phone)) phone = '+234' + phone.slice(1);
    if (/^\+?\d{7,15}$/.test(phone)) phone = '+' + phone.replace(/^\+/, '');
    else { if (rawPhone) skippedPhones++; phone = ''; }
    const timestamp = Date.parse(get('created_time'));
    leads.set(email, { email, phone, name: get('full_name').slice(0, 160), campaign: get('campaign_name').slice(0, 180),
      adSet: get('adset_name').slice(0, 180), ad: get('ad_name').slice(0, 180), form: get('form_name').slice(0, 180),
      platform: get('platform').slice(0, 30), medium: get('is_organic').toLowerCase() === 'true' ? 'organic_social' : 'paid_social',
      date: Number.isFinite(timestamp) ? new Date(timestamp).toISOString() : now });
  }
  return { leads: [...leads.values()], total: recordsList.length, invalid, duplicates, skippedPhones };
}

export async function importMetaLeads(db, csv, commit) {
  const { leads, total, invalid, duplicates, skippedPhones } = parseMetaLeads(csv);
  await ensureMarketingLeadSchema(db);
  const payload = JSON.stringify(leads);
  const source = " FROM json_each(?) j WHERE NOT EXISTS (SELECT 1 FROM marketing_leads l WHERE l.email=json_extract(j.value,'$.email'))";
  let count;
  if (commit) {
    const result = await db.prepare(`INSERT INTO marketing_leads
      (email,phone,first_name,capture_source,lead_magnet,first_source,latest_source,first_medium,latest_medium,
       first_campaign,latest_campaign,first_ad_set,latest_ad_set,first_ad,latest_ad,first_content,latest_content,captured_at,last_activity_at,updated_at)
      SELECT value->>'email',value->>'phone',value->>'name','facebook_lead_ad',value->>'form','meta','meta',
        value->>'medium',value->>'medium',value->>'campaign',value->>'campaign',value->>'adSet',value->>'adSet',
        value->>'ad',value->>'ad',value->>'platform',value->>'platform',value->>'date',value->>'date',?
      ${source} ON CONFLICT(email) DO NOTHING`).bind(new Date().toISOString(), payload).run();
    count = result.meta.changes;
  } else {
    count = (await db.prepare('SELECT COUNT(*) AS count' + source).bind(payload).first()).count;
  }
  return { total, count, invalid, duplicates: duplicates + leads.length - count, skippedPhones };
}
