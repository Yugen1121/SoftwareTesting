const repo = require('../repositories/maintenance.repository');
const equipmentRepo = require('../repositories/equipment.repository');
const db = require('../database/connection');
const ApiError = require('../utils/ApiError');

const releasingStatuses = { completed: 'Maintenance completed', cancelled: 'Maintenance cancelled' };
const activeStatuses = ['scheduled', 'in_progress'];

const rejectPastDate = (scheduledAt) => {
  if (new Date(scheduledAt) < new Date().setHours(0, 0, 0, 0)) {
    throw new ApiError(400, 'Maintenance cannot be scheduled for a past date.');
  }
};

exports.create = async (data, userId = null) => db.withTransaction(async (client) => {
  rejectPastDate(data.scheduledAt);
  const item = await equipmentRepo.findById(data.equipmentId, client, true);
  if (!item) throw new ApiError(404, 'Equipment not found.');
  const maintenance = await repo.create(data, client);
  await equipmentRepo.updateStatus(item.id, 'under_maintenance', client);
  await client.query(
    `INSERT INTO equipment_status_history(equipment_id,old_status,new_status,changed_by,reason)
     VALUES($1,$2,'under_maintenance',$3,'Maintenance scheduled')`, [item.id,item.status,userId]
  );
  return maintenance;
});
exports.list = (filters) => repo.list(filters);
exports.update = async (id, data, userId = null) => db.withTransaction(async (client) => {
  if (data.scheduledAt) rejectPastDate(data.scheduledAt);
  const existing = await repo.findById(id, client, true);
  if (!existing) throw new ApiError(404, 'Maintenance record not found.');
  const updated = await repo.update(id, data, client);
  const releasing = releasingStatuses[data.status] && activeStatuses.includes(existing.status);
  if (releasing) {
    const item = await equipmentRepo.findById(existing.equipment_id, client, true);
    const stillBusy = await repo.hasOtherActive(existing.equipment_id, existing.id, client);
    if (item && item.status === 'under_maintenance' && !stillBusy) {
      await equipmentRepo.updateStatus(item.id, 'available', client);
      await client.query(
        `INSERT INTO equipment_status_history(equipment_id,old_status,new_status,changed_by,reason)
         VALUES($1,'under_maintenance','available',$2,$3)`, [item.id, userId, releasingStatuses[data.status]]
      );
    }
  }
  return updated;
});
