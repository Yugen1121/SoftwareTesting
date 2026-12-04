import React from 'react';
import { MemoryRouter } from 'react-router-dom';
import { render, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';

jest.mock('../lib/api', () => require('./maintenanceBackend').apiMock());

import api from '../lib/api';
import App from '../App';
import { installFakeBackend, isoDay, nineAm, signIn } from './maintenanceBackend';

const PAST_DATE_MESSAGE = 'Maintenance cannot be scheduled for a past date.';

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

const modal = () => document.querySelector('.modal');
const dateInput = () => modal().querySelector('input[type="date"]');

const fillForm = async (user, { equipmentId = '3', type, description, date = isoDay(3) }) => {
  await user.click(await screen.findByRole('button', { name: /schedule maintenance/i }));
  const [equipmentSelect, typeSelect] = within(modal()).getAllByRole('combobox');
  await within(modal()).findByRole('option', { name: 'Camera' });
  await user.selectOptions(equipmentSelect, equipmentId);
  if (type) await user.selectOptions(typeSelect, type);
  await user.type(within(modal()).getByRole('textbox'), description);
  await user.type(dateInput(), date);
};

const submit = (user) => user.click(within(modal()).getByRole('button', { name: /schedule job/i }));

describe('Maintenance page component tests', () => {
  beforeEach(() => {
    jest.clearAllMocks();
    backend = installFakeBackend(api);
    signIn('admin');
  });

  afterEach(() => {
    jest.restoreAllMocks();
  });

  describe('list', () => {
    it('shows each job with its id, equipment, description, date and status', async () => {
      renderApp();

      const row = await rowFor('Replace battery');

      expect(within(row).getByText('MT-0001')).toBeInTheDocument();
      expect(within(row).getByText('Dell Laptop')).toBeInTheDocument();
      const date = new Date(backend.jobs[0].scheduled_at).toLocaleDateString(undefined, { day: 'numeric', month: 'short', year: 'numeric' });
      expect(within(row).getByText(date)).toBeInTheDocument();
      expect(within(row).getByText('Scheduled')).toBeInTheDocument();
    });
  });

  describe('registering equipment for maintenance', () => {
    it('sends the form, closes the modal and shows the new scheduled job', async () => {
      const user = userEvent.setup();
      renderApp();

      await fillForm(user, { type: 'inspection', description: 'Check the lens', date: isoDay(3) });
      await submit(user);

      await waitFor(() => expect(modal()).toBeNull());
      expect(api.post).toHaveBeenCalledWith('/maintenance', {
        equipmentId: '3',
        maintenanceType: 'inspection',
        description: 'Check the lens',
        scheduledAt: nineAm(isoDay(3))
      });
      const row = await rowFor('Check the lens');
      expect(within(row).getByText('Camera')).toBeInTheDocument();
      expect(within(row).getByText('Scheduled')).toBeInTheDocument();
    });

    it('shows the message from the API and keeps the form open when scheduling is refused', async () => {
      const user = userEvent.setup();
      renderApp();
      api.post.mockRejectedValueOnce({ response: { data: { message: PAST_DATE_MESSAGE } } });

      await fillForm(user, { description: 'Refused by the server' });
      await submit(user);

      expect(await screen.findByText(PAST_DATE_MESSAGE)).toBeInTheDocument();
      expect(modal()).not.toBeNull();
    });

    it('disables the submit button while the job is being saved', async () => {
      const user = userEvent.setup();
      renderApp();
      let finish;
      api.post.mockImplementationOnce(
        () =>
          new Promise((resolve) => {
            finish = () => resolve({ data: { success: true, data: {} } });
          })
      );

      await fillForm(user, { description: 'Slow request' });
      await submit(user);

      expect(await screen.findByRole('button', { name: /saving/i })).toBeDisabled();
      finish();
      await waitFor(() => expect(modal()).toBeNull());
    });
  });

  describe('past dates', () => {
    it('sets today as the earliest date that can be chosen', async () => {
      const user = userEvent.setup();
      renderApp();

      await user.click(await screen.findByRole('button', { name: /schedule maintenance/i }));

      expect(dateInput()).toHaveAttribute('min', isoDay(0));
    });

    it.each([
      ['yesterday', -1],
      ['last month', -30]
    ])('does not send a job dated %s and keeps the form open', async (_, offset) => {
      const user = userEvent.setup();
      renderApp();

      await fillForm(user, { description: 'Backdated work', date: isoDay(offset) });
      await submit(user);

      expect(dateInput().validity.rangeUnderflow).toBe(true);
      expect(api.post).not.toHaveBeenCalled();
      expect(modal()).not.toBeNull();
    });

    it('sends a job dated today', async () => {
      const user = userEvent.setup();
      renderApp();

      await fillForm(user, { description: 'Same day repair', date: isoDay(0) });
      await submit(user);

      await waitFor(() => expect(modal()).toBeNull());
      expect(api.post).toHaveBeenCalledWith('/maintenance', expect.objectContaining({ scheduledAt: nineAm(isoDay(0)) }));
    });
  });

  describe('updating the status', () => {
    it.each(['scheduled', 'in_progress'])('offers Mark complete on a %s job', async (status) => {
      backend.jobs[0].status = status;
      renderApp();

      const row = await rowFor('Replace battery');

      expect(within(row).getByRole('button', { name: 'Mark complete' })).toBeInTheDocument();
    });

    it.each(['completed', 'cancelled'])('does not offer Mark complete on a %s job', async (status) => {
      backend.jobs[0].status = status;
      renderApp();

      const row = await rowFor('Replace battery');

      expect(within(row).queryByRole('button', { name: 'Mark complete' })).toBeNull();
    });

    it('sends the status change and shows the job as completed', async () => {
      const user = userEvent.setup();
      renderApp();

      const row = await rowFor('Replace battery');
      await user.click(within(row).getByRole('button', { name: 'Mark complete' }));

      await waitFor(() => expect(api.patch).toHaveBeenCalledWith('/maintenance/1', { status: 'completed' }));
      await waitFor(async () => {
        const updated = await rowFor('Replace battery');
        expect(within(updated).getByText('Completed')).toBeInTheDocument();
        expect(within(updated).queryByRole('button', { name: 'Mark complete' })).toBeNull();
      });
    });

    it('alerts the message from the API and leaves the job as it was when the update fails', async () => {
      const user = userEvent.setup();
      const alert = jest.spyOn(window, 'alert').mockImplementation(() => {});
      api.patch.mockRejectedValueOnce({ response: { data: { message: 'Maintenance record not found.' } } });
      renderApp();

      const row = await rowFor('Replace battery');
      await user.click(within(row).getByRole('button', { name: 'Mark complete' }));

      await waitFor(() => expect(alert).toHaveBeenCalledWith('Maintenance record not found.'));
      expect(within(await rowFor('Replace battery')).getByText('Scheduled')).toBeInTheDocument();
    });

    it('current behaviour: offers no way to start or cancel a job', async () => {
      renderApp();

      const row = await rowFor('Replace battery');

      expect(within(row).getAllByRole('button').map((button) => button.textContent)).toEqual(['Mark complete']);
    });
  });

  describe('roles', () => {
    it.each(['admin', 'manager'])('lets the %s role schedule and complete jobs', async (role) => {
      signIn(role);
      renderApp();

      const row = await rowFor('Replace battery');

      expect(screen.getByRole('button', { name: /schedule maintenance/i })).toBeInTheDocument();
      expect(within(row).getByRole('button', { name: 'Mark complete' })).toBeInTheDocument();
    });

    it('lets a technician complete jobs but not schedule them', async () => {
      signIn('technician');
      renderApp();

      const row = await rowFor('Replace battery');

      expect(screen.queryByRole('button', { name: /schedule maintenance/i })).toBeNull();
      expect(within(row).getByRole('button', { name: 'Mark complete' })).toBeInTheDocument();
    });

    it('gives a normal user no Maintenance link, schedule button or Mark complete button', async () => {
      signIn('user');
      renderApp();

      await rowFor('Replace battery');

      expect(screen.queryByRole('link', { name: 'Maintenance' })).toBeNull();
      expect(screen.queryByRole('button', { name: /schedule maintenance/i })).toBeNull();
      expect(screen.queryByRole('button', { name: 'Mark complete' })).toBeNull();
    });

    it('current behaviour: a normal user who types the address still gets the Maintenance page', async () => {
      signIn('user');
      api.get.mockImplementation(() => Promise.reject({ response: { data: { message: 'Insufficient permissions.' } } }));
      renderApp();

      expect(await screen.findByRole('heading', { name: 'Maintenance' })).toBeInTheDocument();
      expect(await screen.findByText('Insufficient permissions.')).toBeInTheDocument();
    });

    it('treats a signed-in user with no role as having no maintenance actions', async () => {
      localStorage.setItem('equiply_user', JSON.stringify({ id: 1, email: 'norole@example.com' }));
      renderApp();

      await rowFor('Replace battery');

      expect(screen.queryByRole('button', { name: /schedule maintenance/i })).toBeNull();
      expect(screen.queryByRole('button', { name: 'Mark complete' })).toBeNull();
    });
  });

  describe('closing the form without saving', () => {
    it.each([
      ['Cancel', () => within(modal()).getByRole('button', { name: 'Cancel' })],
      ['the X button', () => modal().querySelector('.modal-head button')]
    ])('closes with %s and sends nothing', async (_, closeButton) => {
      const user = userEvent.setup();
      renderApp();
      await user.click(await screen.findByRole('button', { name: /schedule maintenance/i }));

      await user.click(closeButton());

      expect(modal()).toBeNull();
      expect(api.post).not.toHaveBeenCalled();
    });
  });

  describe('missing data', () => {
    it('shows the equipment id when a job has no equipment name', async () => {
      delete backend.jobs[0].equipment_name;
      renderApp();

      const row = await rowFor('Replace battery');

      expect(within(row).getByText('1')).toBeInTheDocument();
    });

    it.each(['scheduledAt', 'scheduled_date', 'scheduledDate'])('reads the date from %s when scheduled_at is absent', async (field) => {
      const value = backend.jobs[0].scheduled_at;
      delete backend.jobs[0].scheduled_at;
      backend.jobs[0][field] = value;
      renderApp();

      const row = await rowFor('Replace battery');

      const date = new Date(value).toLocaleDateString(undefined, { day: 'numeric', month: 'short', year: 'numeric' });
      expect(within(row).getByText(date)).toBeInTheDocument();
    });

    it('shows a dash when a job has no date at all', async () => {
      delete backend.jobs[0].scheduled_at;
      renderApp();

      const row = await rowFor('Replace battery');

      expect(within(row).getByText('—')).toBeInTheDocument();
    });

    it('labels equipment that has no name by its id in the dropdown', async () => {
      const user = userEvent.setup();
      delete backend.equipment[2].name;
      renderApp();

      await user.click(await screen.findByRole('button', { name: /schedule maintenance/i }));

      expect(await within(modal()).findByRole('option', { name: 'Equipment 3' })).toBeInTheDocument();
    });
  });

  describe('lists with zero, one and many entries', () => {
    const bodyRows = () => document.querySelectorAll('tbody tr');
    const search = (user, text) => user.type(screen.getByPlaceholderText('Search records...'), text);

    it('says there are no records when there are no jobs', async () => {
      backend.jobs.splice(0);
      renderApp();

      expect(await screen.findByText('No records found')).toBeInTheDocument();
      expect(bodyRows()).toHaveLength(0);
    });

    it('shows a single job as a single row', async () => {
      backend.jobs.splice(1);
      renderApp();

      await rowFor('Replace battery');

      expect(bodyRows()).toHaveLength(1);
    });

    it.each([
      ['nothing', 'zzzz', 0],
      ['one job', 'lamp', 1],
      ['several jobs', 'p', 2]
    ])('narrows the list to %s when searching', async (_, text, expected) => {
      const user = userEvent.setup();
      renderApp();
      await rowFor('Replace battery');

      await search(user, text);

      expect(bodyRows()).toHaveLength(expected);
    });

    it.each([0, 1, 3])('offers %i equipment choices in the dropdown', async (count) => {
      const user = userEvent.setup();
      backend.equipment.splice(count);
      renderApp();
      await rowFor('Replace battery');

      await user.click(screen.getByRole('button', { name: /schedule maintenance/i }));

      const [equipmentSelect] = within(modal()).getAllByRole('combobox');
      expect(within(equipmentSelect).getAllByRole('option')).toHaveLength(count + 1);
    });
  });
});
