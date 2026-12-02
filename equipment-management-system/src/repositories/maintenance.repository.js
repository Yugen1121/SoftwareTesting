const db = require('../database/connection');
exports.create = async (d, client = db) => {
  const { rows } = await client.query(
    `INSERT INTO maintenance(equipment_id,technician_id,maintenance_type,description,scheduled_at, status)
     VALUES($1,$2,$3,$4,$5, $6) RETURNING *`,
    [d.equipmentId,d.technicianId || null,d.maintenanceType,d.description || null,d.scheduledAt, d.status || 'scheduled']
  );
  return rows[0];
};
exports.findById = async (id, client = db, lock = false) => {
  const { rows } = await client.query(`SELECT * FROM maintenance WHERE id=$1 ${lock ? 'FOR UPDATE' : ''}`,[id]);
  return rows[0] || null;
};
exports.hasOtherActive = async (equipmentId, excludeId, client = db) => {
  const { rows } = await client.query(
    `SELECT 1 FROM maintenance WHERE equipment_id=$1 AND id<>$2 AND status IN ('scheduled','in_progress') LIMIT 1`,
    [equipmentId, excludeId]
  );
  return rows.length > 0;
};
exports.list = async ({ overdue = false } = {}) => {
  const { rows } = await db.query(
    `SELECT m.*,e.equipment_code,e.name AS equipment_name,u.full_name AS technician_name
     FROM maintenance m JOIN equipment e ON e.id=m.equipment_id
     LEFT JOIN users u ON u.id=m.technician_id
     WHERE ($1::boolean = false OR (m.scheduled_at < NOW() AND m.status IN ('scheduled','in_progress')))
     ORDER BY m.scheduled_at`, [overdue]
  );
  return rows;
};
exports.update = async (id, d, client = db) => {
  const map = { technicianId:'technician_id', maintenanceType:'maintenance_type', description:'description', scheduledAt:'scheduled_at', status:'status' };
  const keys = Object.keys(d).filter(k => map[k]);
  if (!keys.length) return exports.findById(id, client);
  const vals = keys.map(k => d[k]);
  const sets = keys.map((k,i) => `${map[k]}=$${i+1}`);
  if (d.status === 'completed') { vals.push(new Date()); sets.push(`completed_at=$${vals.length}`); }
  else if (d.status) { sets.push('completed_at=NULL'); }
  vals.push(id);
  const { rows } = await client.query(`UPDATE maintenance SET ${sets.join(',')} WHERE id=$${vals.length} RETURNING *`, vals);
  return rows[0] || null;
};
