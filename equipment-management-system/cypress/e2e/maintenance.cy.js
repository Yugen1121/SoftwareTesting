describe('Maintenance scheduling, completion, and Reports count updates', () => {
  const baseUrl = 'http://localhost:5173';
  const workDescription = `Cypress preventive check ${Date.now()}`;

  const todayIsoDate = new Date().toISOString().split('T')[0];

    const getMaintenanceReportCount = () => {
        try {
        const x = cy
        .contains('section.panel.list-panel', 'Maintenance activity')
        .contains('tr', /pending|scheduled|in_progress|in progress/i)
        .find('td')
        .last()
        .invoke('text')
        .then((rawText) => Number(rawText.trim()));
        return x
        }catch(e){
            return "0"
        }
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