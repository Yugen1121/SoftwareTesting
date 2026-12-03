import React from 'react';
import { MemoryRouter } from 'react-router-dom';
import { render, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';

jest.mock('../lib/api', () => require('./maintenanceBackend').apiMock());

import api from '../lib/api';
import App from '../App';
import { installFakeBackend, isoDay, signIn } from './maintenanceBackend';

let backend;

const renderApp = (path = '/maintenance') =>
  render(
    <MemoryRouter initialEntries={[path]}>
      <App />
    </MemoryRouter>
  );

const rowFor = async (text) => {
  const cell = await screen.findByText(text);
  return cell.closest('tr');
};

const goTo = async (user, linkName) => {
  const links = await screen.findAllByRole('link', { name: linkName });
  await user.click(links[0]);
};

const statValue = (label) => screen.getByText(label).closest('.stat-card').querySelector('.stat-value');

const readReports = async (user) => {
  await goTo(user, 'Reports');
  await waitFor(() => expect(statValue('Available equipment')).toHaveTextContent(/^\d+$/));
  const panel = screen.getByRole('heading', { name: 'Maintenance activity' }).closest('section');
  const count = (status) => {
    const cell = within(panel).queryByText(status);
    return cell ? Number(cell.closest('tr').lastElementChild.textContent) : 0;
  };
  return {
    available: Number(statValue('Available equipment').textContent),
    scheduled: count('Scheduled'),
    inProgress: count('In Progress'),
    completed: count('Completed'),
    cancelled: count('Cancelled')
  };
};

const readEquipment = async (user, code) => {
  await goTo(user, 'Equipment');
  const row = await rowFor(code);
  return {
    row,
    inMaintenance: screen.getByText(/in maintenance/).textContent
  };
};

const scheduleJob = async (user, description) => {
  await goTo(user, 'Maintenance');
  await user.click(await screen.findByRole('button', { name: /schedule maintenance/i }));
  const modal = document.querySelector('.modal');
  await within(modal).findByRole('option', { name: 'Camera' });
  await user.selectOptions(within(modal).getAllByRole('combobox')[0], '3');
  await user.type(within(modal).getByRole('textbox'), description);
  await user.type(modal.querySelector('input[type="date"]'), isoDay(2));
  await user.click(within(modal).getByRole('button', { name: /schedule job/i }));
  await waitFor(() => expect(document.querySelector('.modal')).toBeNull());
};

const completeJob = async (user, description) => {
  await goTo(user, 'Maintenance');
  const row = await rowFor(description);
  await user.click(within(row).getByRole('button', { name: 'Mark complete' }));
  await waitFor(async () => expect(within(await rowFor(description)).getByText('Completed')).toBeInTheDocument());
};

describe('Maintenance flow integration tests', () => {
  beforeEach(() => {
    jest.clearAllMocks();
    backend = installFakeBackend(api);
    signIn('admin');
  });

  it('shows a newly scheduled job on the Maintenance, Equipment and Reports pages', async () => {
    const user = userEvent.setup();
    renderApp();
    const before = await readReports(user);

    await scheduleJob(user, 'Clean the sensor');

    expect(within(await rowFor('Clean the sensor')).getByText('Scheduled')).toBeInTheDocument();
    const equipment = await readEquipment(user, 'CAM-001');
    expect(within(equipment.row).getByText('Under Maintenance')).toBeInTheDocument();
    expect(equipment.inMaintenance).toBe('2 in maintenance');
    expect(await readReports(user)).toEqual({
      ...before,
      scheduled: before.scheduled + 1,
      available: before.available - 1
    });
  });

  it('returns the equipment to available and moves the job to completed in the reports', async () => {
    const user = userEvent.setup();
    renderApp();
    const before = await readReports(user);
    await scheduleJob(user, 'Calibrate the shutter');

    await completeJob(user, 'Calibrate the shutter');

    const equipment = await readEquipment(user, 'CAM-001');
    expect(within(equipment.row).getByText('Available')).toBeInTheDocument();
    expect(equipment.inMaintenance).toBe('1 in maintenance');
    expect(await readReports(user)).toEqual({ ...before, completed: before.completed + 1 });
  });

  it('shows a job that is in progress on all three pages and lets it be completed', async () => {
    const user = userEvent.setup();
    backend.changeJob(1, { status: 'in_progress' });
    renderApp();

    const row = await rowFor('Replace battery');
    expect(within(row).getByText('In Progress')).toBeInTheDocument();
    const equipment = await readEquipment(user, 'LAP-001');
    expect(within(equipment.row).getByText('Under Maintenance')).toBeInTheDocument();
    const during = await readReports(user);
    expect(during).toMatchObject({ inProgress: 1, scheduled: 0, available: 2 });

    await completeJob(user, 'Replace battery');

    expect(await readReports(user)).toEqual({
      ...during,
      inProgress: 0,
      completed: during.completed + 1,
      available: 3
    });
  });

  it('shows a cancelled job with its equipment available again', async () => {
    const user = userEvent.setup();
    backend.changeJob(1, { status: 'cancelled' });
    renderApp();

    const row = await rowFor('Replace battery');
    expect(within(row).getByText('Cancelled')).toBeInTheDocument();
    expect(within(row).queryByRole('button', { name: 'Mark complete' })).toBeNull();
    const equipment = await readEquipment(user, 'LAP-001');
    expect(within(equipment.row).getByText('Available')).toBeInTheDocument();
    expect(equipment.inMaintenance).toBe('0 in maintenance');
    expect(await readReports(user)).toMatchObject({ cancelled: 1, scheduled: 0, available: 3 });
  });

  it('current behaviour: the Reports page does not show how many jobs are overdue', async () => {
    const user = userEvent.setup();
    backend.jobs[0].scheduled_at = new Date(Date.now() - 48 * 60 * 60 * 1000).toISOString();
    renderApp();

    await readReports(user);

    expect(api.get).toHaveBeenCalledWith('/reports/summary');
    expect(screen.queryByText(/overdue/i)).toBeNull();
  });

  it('current behaviour: the Reports table says there are no records while it is still loading', async () => {
    api.get.mockImplementation(() => new Promise(() => {}));

    renderApp('/reports');

    expect(await screen.findByText('No records found')).toBeInTheDocument();
  });
});
