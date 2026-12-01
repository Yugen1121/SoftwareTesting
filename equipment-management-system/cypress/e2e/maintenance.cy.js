describe('Maintenance scheduling, completion, and Reports count updates', () => {
  const baseUrl = 'http://localhost:5173';
  const workDescription = `Cypress preventive check ${Date.now()}`;

  const todayIsoDate = new Date().toISOString().split('T')[0];

  // The Reports page only shows a "scheduled" row when at least one scheduled job exists, and a
  // fresh database (such as the one GitHub Actions starts from) has none. So the spec creates its
  // own prerequisite data through the backend API instead of relying on what is already there.
  const apiUrl = 'http://localhost:3000/api';
  const admin = { email: 'admin@example.com', password: 'Admin@123' };
  let adminToken;
  let prerequisiteJobId;

  const authHeaders = () => ({ Authorization: `Bearer ${adminToken}` });

  // This hook can run twice: with no `baseUrl` configured, Cypress reloads the spec when the first
  // cy.visit() goes to a different address, and that reload runs `before` again. So it must be
  // idempotent: it reuses a prerequisite job that already exists instead of creating a second one
  // (a variable cannot remember the first one, because the reload resets the spec).
  before(() => {
    cy.request('POST', `${apiUrl}/auth/login`, admin)
      .then((response) => {
        adminToken = response.body.data.token;
      })
      .then(() => cy.request({ url: `${apiUrl}/maintenance`, headers: authHeaders() }))
      .then((response) => {
        const existing = response.body.data.find(
          (job) => job.maintenance_type === 'Prerequisite job' && job.status === 'scheduled'
        );
        if (existing) {
          prerequisiteJobId = existing.id;
          return;
        }
        // Use an existing equipment item, or create one if the database has none.
        return cy
          .request({ url: `${apiUrl}/equipment`, headers: authHeaders() })
          .then((equipmentResponse) => {
            const rows = equipmentResponse.body.data.rows;
            if (rows.length) return rows[0].id;
            return cy
              .request({
                method: 'POST',
                url: `${apiUrl}/equipment`,
                headers: authHeaders(),
                body: { equipmentCode: 'E2E-001', name: 'E2E Equipment', location: 'Lab' }
              })
              .then((created) => created.body.data.id);
          })
          .then((equipmentId) =>
            cy.request({
              method: 'POST',
              url: `${apiUrl}/maintenance`,
              headers: authHeaders(),
              body: {
                equipmentId,
                maintenanceType: 'Prerequisite job',
                description: 'Created by the Cypress spec so the Reports table has a scheduled row',
                scheduledAt: new Date(Date.now() + 24 * 60 * 60 * 1000).toISOString()
              }
            })
          )
          .then((created) => {
            prerequisiteJobId = created.body.data.id;
          });
      });
  });

  // Remove the prerequisite job from the "scheduled" count again so repeated runs stay tidy.
  after(() => {
    if (prerequisiteJobId) {
      cy.request({
        method: 'PATCH',
        url: `${apiUrl}/maintenance/${prerequisiteJobId}`,
        headers: authHeaders(),
        body: { status: 'completed' }
      });
    }
  });

    const getMaintenanceReportCount = () => {
    return cy
        .contains('section.panel.list-panel', 'Maintenance activity')
        .contains('tr', /pending|scheduled|in_progress|in progress/i)
        .find('td')
        .last()
        .invoke('text')
        .then((rawText) => Number(rawText.trim()));
    };

    beforeEach(() => {

        cy.visit(`${baseUrl}/login`);
        cy.get('input[type="email"]').clear().type('admin@example.com');
        cy.get('input[type="password"]').clear().type('Admin@123');
        cy.contains('button', 'Sign in').click()

        cy.url().should('not.include', '/login');
    });

        it('schedules maintenance, verifies count in Reports, marks complete, and verifies updated count', () => {
    cy.visit(`${baseUrl}/reports`);

    getMaintenanceReportCount().then((initialPendingCount) => {
        cy.visit(`${baseUrl}/maintenance`);
        cy.contains('button', 'Schedule maintenance').click();

        cy.get('.modal').within(() => {
        cy.get('select').eq(0).find('option').eq(1).invoke('val').then((equipmentVal) => {
            expect(equipmentVal, 'at least one equipment item exists').to.be.ok;
            cy.get('select').eq(0).select(equipmentVal);
        });

        cy.get('select').eq(1).select('preventive');
        cy.get('textarea').type(workDescription);
        cy.get('input[type="date"]').type(todayIsoDate);
        cy.contains('button', 'Schedule job').click();
        });

        cy.get('.modal').should('not.exist');
        cy.contains('tr', workDescription).should('be.visible');

        cy.visit(`${baseUrl}/reports`);
        getMaintenanceReportCount().then((updatedCount) => {
        expect(updatedCount).to.eq(initialPendingCount + 1);
        });

        cy.visit(`${baseUrl}/maintenance`);
        cy.contains('tr', workDescription)
        .should('be.visible')
        .within(() => {
            cy.contains('button', 'Mark complete').click();
        });

        cy.contains('tr', workDescription).within(() => {
        cy.contains(/completed/i).should('be.visible');
        });

        cy.visit(`${baseUrl}/reports`);
        getMaintenanceReportCount().then((finalCount) => {
        expect(finalCount).to.eq(initialPendingCount);
        });
    });
    });
});