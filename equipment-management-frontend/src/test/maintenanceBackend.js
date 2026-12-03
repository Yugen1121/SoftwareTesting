export const apiMock = () => {
  const unwrap = (data) => data?.data ?? data?.items ?? data?.results ?? data;
  const listOf = (data) => {
    const x = unwrap(data);
    return Array.isArray(x) ? x : x?.rows || x?.items || [];
  };
  const apiError = (e) => e?.response?.data?.message || e?.response?.data?.error || e.message || 'Something went wrong';
  return {
    __esModule: true,
    default: { get: jest.fn(), post: jest.fn(), patch: jest.fn() },
    unwrap,
    listOf,
    apiError
  };
};

export const isoDay = (offsetDays = 0) => {
  const date = new Date();
  date.setDate(date.getDate() + offsetDays);
  return new Date(date.getTime() - date.getTimezoneOffset() * 60000).toISOString().slice(0, 10);
};

export const nineAm = (day) => new Date(`${day}T09:00:00`).toISOString();

const respond = (data) => Promise.resolve({ data: { success: true, data } });

const active = ['scheduled', 'in_progress'];
const finished = ['completed', 'cancelled'];

export const installFakeBackend = (api) => {
  const equipment = [
    { id: 1, equipment_code: 'LAP-001', name: 'Dell Laptop', location: 'Lab 1', status: 'under_maintenance' },
    { id: 2, equipment_code: 'PRJ-001', name: 'Projector', location: 'Lab 2', status: 'available' },
    { id: 3, equipment_code: 'CAM-001', name: 'Camera', location: 'Store', status: 'available' }
  ];
  const jobs = [
    {
      id: 1,
      equipment_id: 1,
      equipment_name: 'Dell Laptop',
      maintenance_type: 'corrective',
      description: 'Replace battery',
      scheduled_at: nineAm(isoDay(5)),
      status: 'scheduled'
    },
    {
      id: 2,
      equipment_id: 2,
      equipment_name: 'Projector',
      maintenance_type: 'preventive',
      description: 'Swap lamp',
      scheduled_at: nineAm(isoDay(-10)),
      status: 'completed'
    }
  ];
  let nextId = 3;

  const findEquipment = (id) => equipment.find((item) => item.id === Number(id));

  const changeJob = (id, changes) => {
    const job = jobs.find((entry) => entry.id === Number(id));
    const wasActive = active.includes(job.status);
    Object.assign(job, changes);
    const stillBusy = jobs.some((entry) => entry.equipment_id === job.equipment_id && active.includes(entry.status));
    if (wasActive && finished.includes(job.status) && !stillBusy) {
      findEquipment(job.equipment_id).status = 'available';
    }
    return job;
  };

  const summary = () => ({
    equipment: {
      total: equipment.length,
      available: equipment.filter((item) => item.status === 'available').length
    },
    outstandingFaults: 0,
    overdueMaintenance: jobs.filter((job) => active.includes(job.status) && new Date(job.scheduled_at) < new Date()).length,
    activeBookings: 0
  });

  const activity = () =>
    [...new Set(jobs.map((job) => job.status))]
      .sort()
      .map((status) => ({ status, count: jobs.filter((job) => job.status === status).length }));

  api.get.mockImplementation((path) => {
    if (path === '/maintenance') return respond(jobs.map((job) => ({ ...job })));
    if (path === '/equipment') {
      return respond({ rows: equipment.map((item) => ({ ...item })), total: equipment.length, page: 1, limit: 20 });
    }
    if (path === '/reports/summary') return respond(summary());
    if (path === '/reports/maintenance-activity') return respond(activity());
    return Promise.reject(new Error(`unexpected GET ${path}`));
  });

  api.post.mockImplementation((path, body) => {
    if (path !== '/maintenance') return Promise.reject(new Error(`unexpected POST ${path}`));
    const item = findEquipment(body.equipmentId);
    const job = {
      id: nextId++,
      equipment_id: item.id,
      equipment_name: item.name,
      maintenance_type: body.maintenanceType,
      description: body.description,
      scheduled_at: body.scheduledAt,
      status: 'scheduled'
    };
    jobs.push(job);
    item.status = 'under_maintenance';
    return respond({ ...job });
  });

  api.patch.mockImplementation((path, body) => {
    const match = /^\/maintenance\/(\d+)$/.exec(path);
    if (!match) return Promise.reject(new Error(`unexpected PATCH ${path}`));
    return respond({ ...changeJob(match[1], body) });
  });

  return { equipment, jobs, changeJob };
};

export const signIn = (role) => {
  localStorage.setItem('equiply_token', 'test-token');
  localStorage.setItem('equiply_user', JSON.stringify({ id: 1, email: `${role}@example.com`, role }));
};
