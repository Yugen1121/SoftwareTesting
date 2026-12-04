const service = require('../services/maintenance.service');
const { success } = require('../utils/response');
const isOverdueFlag = (value) => ['true', '1'].includes(String(value).toLowerCase());
exports.create = async (req,res) => success(res, await service.create(req.body, req.user.id), 'Maintenance scheduled.', 201);
exports.list = async (req,res) => success(res, await service.list({ overdue:isOverdueFlag(req.query.overdue) }));
exports.update = async (req,res) => success(res, await service.update(req.params.id,req.body,req.user.id), 'Maintenance updated.');
