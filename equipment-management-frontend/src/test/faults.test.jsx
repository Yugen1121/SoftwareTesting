import React from 'react';
import { MemoryRouter } from 'react-router-dom';
import { render, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';

jest.mock('../lib/api', () => {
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
});

import api from '../lib/api';
import App from '../App';

const respond = (data) => Promise.resolve({ data: { success: true, data } });

let faults;
let nextId;

const equipment = [
  { id: 1, name: 'Dell Laptop' },
  { id: 2, name: 'Projector' }
];

const openFaultCount = () => faults.filter((f) => ['open', 'in_progress'].includes(f.status)).length;

const installFakeBackend = () => {
  faults = [
    {
      id: 1,
      equipment_id: 1,
      equipment_name: 'Dell Laptop',
      description: 'Screen flickers',
      severity: 'high',
      status: 'open',
      reported_at: '2026-11-30T10:00:00.000Z'
    },
    {
      id: 2,
      equipment_id: 2,
      equipment_name: 'Projector',
      description: 'Cracked case',
      severity: 'low',
      status: 'resolved',
      reported_at: '2026-11-29T10:00:00.000Z'
    }
  ];
  nextId = 3;

  api.get.mockImplementation((path) => {
    if (path === '/faults') return respond(faults.map((f) => ({ ...f })));
    if (path === '/equipment') return respond({ rows: equipment, total: equipment.length, page: 1, limit: 20 });
    if (path === '/reports/summary') {
      return respond({
        equipment: { total: equipment.length, available: equipment.length },
        outstandingFaults: openFaultCount(),
        overdueMaintenance: 0,
        activeBookings: 0
      });
    }
    if (path === '/reports/maintenance-activity') return respond([]);
    if (path === '/bookings' || path === '/maintenance') return respond([]);
    return Promise.reject(new Error(`unexpected GET ${path}`));
  });

  api.post.mockImplementation((path, body) => {
    if (path !== '/faults') return Promise.reject(new Error(`unexpected POST ${path}`));
    const item = equipment.find((e) => String(e.id) === String(body.equipmentId));
    const created = {
      id: nextId++,
      equipment_id: Number(body.equipmentId),
      equipment_name: item.name,
      description: body.description,
      severity: body.severity,
      status: 'open',
      reported_at: new Date().toISOString()
    };
    faults.unshift(created);
    return respond(created);
  });

  api.patch.mockImplementation((path, body) => {
    const match = /^\/faults\/(\d+)$/.exec(path);
    if (!match) return Promise.reject(new Error(`unexpected PATCH ${path}`));
    const fault = faults.find((f) => f.id === Number(match[1]));
    Object.assign(fault, body);
    return respond({ ...fault });
  });
};

const signIn = (role) => {
  localStorage.setItem('equiply_token', 'test-token');
  localStorage.setItem('equiply_user', JSON.stringify({ id: 1, email: 'admin@example.com', role }));
};

const renderApp = (path = '/faults') =>
  render(
    <MemoryRouter initialEntries={[path]}>
      <App />
    </MemoryRouter>
  );

const rowFor = async (text) => {
  const cell = await screen.findByText(text);
  return cell.closest('tr');
};

const reportFault = async (user, { description, severity, equipmentId = '1' }) => {
  await user.click(await screen.findByRole('button', { name: /report a fault/i }));
  const modal = document.querySelector('.modal');
  const [equipmentSelect, severitySelect] = within(modal).getAllByRole('combobox');
  await user.selectOptions(equipmentSelect, equipmentId);
  await user.type(within(modal).getByPlaceholderText(/describe the fault/i), description);
  if (severity) await user.selectOptions(severitySelect, severity);
  await user.click(within(modal).getByRole('button', { name: /submit report/i }));
};

const goTo = async (user, linkName) => {
  const links = await screen.findAllByRole('link', { name: linkName });
  await user.click(links[0]);
};

const openFaultsCard = async () => {
  const label = await screen.findByText('Open faults');
  return within(label.closest('.stat-card')).getByText(/^\d+$|^—$/);
};

describe('Fault report flow component tests', () => {
  beforeEach(() => {
    jest.clearAllMocks();
    installFakeBackend();
    signIn('admin');
  });

  it('lists existing faults with their id, severity and status', async () => {
    renderApp();

    const open = await rowFor('Screen flickers');
    expect(within(open).getByText('FR-0001')).toBeInTheDocument();
    expect(within(open).getByText('High')).toBeInTheDocument();
    expect(within(open).getByText('Open')).toBeInTheDocument();
    const resolved = await rowFor('Cracked case');
    expect(within(resolved).getByText('Resolved')).toBeInTheDocument();
  });

  it('reports a fault: sends the form, closes the modal and shows the new open fault', async () => {
    const user = userEvent.setup();
    renderApp();

    await reportFault(user, { description: 'Keyboard keys stick' });

    await waitFor(() => expect(document.querySelector('.modal')).toBeNull());
    expect(api.post).toHaveBeenCalledWith('/faults', {
      equipmentId: '1',
      description: 'Keyboard keys stick',
      severity: 'medium'
    });
    const row = await rowFor('Keyboard keys stick');
    expect(within(row).getByText('Open')).toBeInTheDocument();
    expect(within(row).getByText('Medium')).toBeInTheDocument();
  });

  it('sends the severity that was chosen in the form', async () => {
    const user = userEvent.setup();
    renderApp();

    await reportFault(user, { description: 'Smoke from the power supply', severity: 'critical', equipmentId: '2' });

    await waitFor(() => expect(api.post).toHaveBeenCalledTimes(1));
    expect(api.post).toHaveBeenCalledWith('/faults', {
      equipmentId: '2',
      description: 'Smoke from the power supply',
      severity: 'critical'
    });
    const row = await rowFor('Smoke from the power supply');
    expect(within(row).getByText('Critical')).toBeInTheDocument();
  });

  it('shows the error and keeps the form open when reporting fails', async () => {
    const user = userEvent.setup();
    renderApp();
    api.post.mockRejectedValueOnce({ response: { data: { message: 'Validation failed.' } } });

    await reportFault(user, { description: 'Will be rejected' });

    expect(await screen.findByText('Validation failed.')).toBeInTheDocument();
    expect(document.querySelector('.modal')).not.toBeNull();
    expect(faults.some((f) => f.description === 'Will be rejected')).toBe(false);
  });

  it('disables the submit button while the report is being sent', async () => {
    const user = userEvent.setup();
    renderApp();
    let finish;
    api.post.mockImplementationOnce(
      () =>
        new Promise((resolve) => {
          finish = () => resolve({ data: { success: true, data: {} } });
        })
    );

    await reportFault(user, { description: 'Slow request' });

    const submitting = await screen.findByRole('button', { name: /submitting/i });
    expect(submitting).toBeDisabled();
    finish();
    await waitFor(() => expect(document.querySelector('.modal')).toBeNull());
  });

  it('offers Resolve on an open fault and not on a resolved one', async () => {
    renderApp();

    const open = await rowFor('Screen flickers');
    const resolved = await rowFor('Cracked case');

    expect(within(open).getByRole('button', { name: 'Resolve' })).toBeInTheDocument();
    expect(within(resolved).queryByRole('button', { name: 'Resolve' })).toBeNull();
  });

  it('does not offer Resolve to a normal user', async () => {
    localStorage.clear();
    signIn('user');
    renderApp();

    await rowFor('Screen flickers');

    expect(screen.queryByRole('button', { name: 'Resolve' })).toBeNull();
  });

  it('resolves a fault: sends the status change and shows it as resolved without the button', async () => {
    const user = userEvent.setup();
    renderApp();

    const open = await rowFor('Screen flickers');
    await user.click(within(open).getByRole('button', { name: 'Resolve' }));

    await waitFor(() => expect(api.patch).toHaveBeenCalledWith('/faults/1', { status: 'resolved' }));
    await waitFor(async () => {
      const row = await rowFor('Screen flickers');
      expect(within(row).getByText('Resolved')).toBeInTheDocument();
      expect(within(row).queryByRole('button', { name: 'Resolve' })).toBeNull();
    });
  });

  it('shows the Reports page "Open faults" figure rising by 1 after a report and falling by 1 after a resolve', async () => {
    const user = userEvent.setup();
    renderApp();

    await goTo(user, 'Reports');
    expect(await openFaultsCard()).toHaveTextContent('1');

    await goTo(user, 'Fault reports');
    await reportFault(user, { description: 'Fan makes a grinding noise' });
    await waitFor(() => expect(document.querySelector('.modal')).toBeNull());
    await goTo(user, 'Reports');
    await waitFor(async () => expect(await openFaultsCard()).toHaveTextContent('2'));

    await goTo(user, 'Fault reports');
    const row = await rowFor('Fan makes a grinding noise');
    await user.click(within(row).getByRole('button', { name: 'Resolve' }));
    await waitFor(() => expect(api.patch).toHaveBeenCalledWith('/faults/3', { status: 'resolved' }));
    await goTo(user, 'Reports');
    await waitFor(async () => expect(await openFaultsCard()).toHaveTextContent('1'));
  });
});
