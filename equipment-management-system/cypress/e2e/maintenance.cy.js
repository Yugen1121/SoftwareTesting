describe('Maintenance scheduling, status updates and Reports updates', () => {
  const apiUrl = 'http://localhost:3000/api';
  const admin = { email: 'admin@example.com', password: 'Admin@123' };
  const codePrefix = `E2E-MT-${Date.now()}`;
  const pastDateMessage = 'Maintenance cannot be scheduled for a past date.';
  let adminToken;
  let adminUser;
  let equipmentNumber = 0;

  const visitSignedIn = (path) =>
    cy.visit(path, {
      onBeforeLoad(win) {
        win.localStorage.setItem('equiply_token', adminToken);
        win.localStorage.setItem('equiply_user', JSON.stringify(adminUser));
      }
    });

  const apiRequest = (method, path, body, options = {}) =>
    cy.request({
      method,
      url: `${apiUrl}${path}`,
      headers: { Authorization: `Bearer ${adminToken}` },
      body,
      ...options
    });

  const localDate = (offsetDays = 0) => {
    const date = new Date();
    date.setDate(date.getDate() + offsetDays);
    return new Date(date.getTime() - date.getTimezoneOffset() * 60000).toISOString().slice(0, 10);
  };

  const nineAm = (offsetDays) => new Date(`${localDate(offsetDays)}T09:00:00`).toISOString();

  const createEquipment = () => {
    equipmentNumber += 1;
    const code = `${codePrefix}-${equipmentNumber}`;
    return apiRequest('POST', '/equipment', { equipmentCode: code, name: `Cypress rig ${code}`, location: 'Lab' })
      .then((response) => ({ id: response.body.data.id, code }));
  };

  const createJob = (equipmentId, description) =>
    apiRequest('POST', '/maintenance', {
      equipmentId,
      maintenanceType: 'inspection',
      description,
      scheduledAt: nineAm(1)
    }).then((response) => response.body.data.id);

  const setJobStatus = (jobId, status) => apiRequest('PATCH', `/maintenance/${jobId}`, { status });

  const readReports = () => {
    visitSignedIn('/reports');
    cy.contains('.stat-card', 'Available equipment')
      .find('.stat-value')
      .should(($value) => {
        expect($value.text().trim()).to.match(/^\d+$/);
      });
    return cy.get('body').then(($body) => {
      const available = Number($body.find('.stat-card:contains("Available equipment") .stat-value').text().trim());
      const rows = $body.find('section.list-panel tbody tr').toArray();
      const count = (status) => {
        const row = rows.find((tr) => tr.cells[0].textContent.trim() === status);
        return row ? Number(row.cells[1].textContent.trim()) : 0;
      };
      return {
        available,
        scheduled: count('Scheduled'),
        inProgress: count('In Progress'),
        completed: count('Completed'),
        cancelled: count('Cancelled')
      };
    });
  };

  const openScheduleForm = (equipmentId, description, date) => {
    visitSignedIn('/maintenance');
    cy.contains('button', 'Schedule maintenance').click();
    cy.get('.modal').within(() => {
      cy.get('select').eq(0).select(String(equipmentId));
      cy.get('select').eq(1).select('preventive');
      cy.get('textarea').type(description);
      cy.get('input[type="date"]').type(date);
      cy.contains('button', 'Schedule job').click();
    });
  };

  const scheduleThroughForm = (equipmentId, description) => {
    openScheduleForm(equipmentId, description, localDate());
    cy.get('.modal').should('not.exist');
  };

  const expectJobStatus = (description, status) => {
    visitSignedIn('/maintenance');
    cy.contains('tr', description).find('.status').should('have.text', status);
  };

  const expectEquipmentStatus = (code, status) => {
    visitSignedIn('/equipment');
    cy.contains('tr', code).find('.status').should('have.text', status);
  };

  const markComplete = (description) => {
    visitSignedIn('/maintenance');
    cy.contains('tr', description).contains('button', 'Mark complete').click();
    cy.contains('tr', description).find('.status').should('have.text', 'Completed');
    cy.contains('tr', description).contains('button', 'Mark complete').should('not.exist');
  };

  before(() => {
    cy.request('POST', `${apiUrl}/auth/login`, admin).then((response) => {
      adminToken = response.body.data.token;
      adminUser = response.body.data.user;
    });
  });

  after(() => {
    apiRequest('GET', '/maintenance').then((response) => {
      response.body.data
        .filter((job) => job.equipment_code.startsWith(codePrefix) && ['scheduled', 'in_progress'].includes(job.status))
        .forEach((job) => setJobStatus(job.id, 'cancelled'));
    });
  });

  it('schedules maintenance, verifies count in Reports, marks complete, and verifies updated count', () => {
    const description = `Cypress preventive check ${Date.now()}`;

    createEquipment().then((equipment) => {
      readReports().then((initial) => {
        scheduleThroughForm(equipment.id, description);
        cy.contains('tr', description).should('be.visible');

        readReports().its('scheduled').should('eq', initial.scheduled + 1);

        markComplete(description);

        readReports().its('scheduled').should('eq', initial.scheduled);
      });
    });
  });

  it('registers equipment for maintenance and updates its status and the reports until it is completed', () => {
    const description = `Cypress register rig ${Date.now()}`;

    createEquipment().then((equipment) => {
      expectEquipmentStatus(equipment.code, 'Available');

      readReports().then((initial) => {
        scheduleThroughForm(equipment.id, description);

        expectJobStatus(description, 'Scheduled');
        expectEquipmentStatus(equipment.code, 'Under Maintenance');
        readReports().should('deep.equal', {
          ...initial,
          scheduled: initial.scheduled + 1,
          available: initial.available - 1
        });

        markComplete(description);

        expectEquipmentStatus(equipment.code, 'Available');
        readReports().should('deep.equal', { ...initial, completed: initial.completed + 1 });
      });
    });
  });

  it('does not allow equipment to be registered for maintenance on a past date', () => {
    const description = `Cypress backdated work ${Date.now()}`;

    createEquipment().then((equipment) => {
      readReports().then((initial) => {
        openScheduleForm(equipment.id, description, localDate(-1));

        cy.get('.modal input[type="date"]').should(($input) => {
          expect($input[0].validity.rangeUnderflow).to.equal(true);
        });
        cy.get('.modal').should('be.visible');

        apiRequest(
          'POST',
          '/maintenance',
          { equipmentId: equipment.id, maintenanceType: 'preventive', description, scheduledAt: nineAm(-1) },
          { failOnStatusCode: false }
        ).then((response) => {
          expect(response.status).to.equal(400);
          expect(response.body.message).to.equal(pastDateMessage);
        });

        apiRequest('GET', '/maintenance').then((response) => {
          expect(response.body.data.filter((job) => job.description === description)).to.have.length(0);
        });
        expectEquipmentStatus(equipment.code, 'Available');
        readReports().should('deep.equal', initial);
      });
    });
  });

  it('shows a job that is in progress and lets it be completed', () => {
    const description = `Cypress underway job ${Date.now()}`;

    createEquipment().then((equipment) => {
      readReports().then((initial) => {
        createJob(equipment.id, description).then((jobId) => setJobStatus(jobId, 'in_progress'));

        expectJobStatus(description, 'In Progress');
        expectEquipmentStatus(equipment.code, 'Under Maintenance');
        readReports().should('deep.equal', {
          ...initial,
          inProgress: initial.inProgress + 1,
          available: initial.available - 1
        });

        markComplete(description);

        expectEquipmentStatus(equipment.code, 'Available');
        readReports().should('deep.equal', { ...initial, completed: initial.completed + 1 });
      });
    });
  });

  it('shows a cancelled job and returns the equipment to available', () => {
    const description = `Cypress dropped job ${Date.now()}`;

    createEquipment().then((equipment) => {
      readReports().then((initial) => {
        createJob(equipment.id, description).then((jobId) => setJobStatus(jobId, 'cancelled'));

        expectJobStatus(description, 'Cancelled');
        cy.contains('tr', description).contains('button', 'Mark complete').should('not.exist');
        expectEquipmentStatus(equipment.code, 'Available');
        readReports().should('deep.equal', { ...initial, cancelled: initial.cancelled + 1 });
      });
    });
  });

  it('keeps equipment under maintenance until every job on it is finished', () => {
    const first = `Cypress first of two ${Date.now()}`;
    const second = `Cypress second of two ${Date.now()}`;

    createEquipment().then((equipment) => {
      createJob(equipment.id, first);
      createJob(equipment.id, second);

      markComplete(first);
      expectEquipmentStatus(equipment.code, 'Under Maintenance');

      markComplete(second);
      expectEquipmentStatus(equipment.code, 'Available');
    });
  });
});
