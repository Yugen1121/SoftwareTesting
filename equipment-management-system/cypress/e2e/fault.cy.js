describe('Fault reporting, resolving, and Reports count updates', () => {
  const uniqueTag = Date.now();

  const getOpenFaultsCount = () =>
    cy
      .contains('.stat-card', 'Open faults')
      .find('.stat-value')
      .should(($value) => {
        expect($value.text().trim()).to.match(/^\d+$/);
      })
      .then(($value) => Number($value.text().trim()));

  const reportFault = (description, severity) => {
    cy.visit('/faults');
    cy.contains('button', 'Report a fault').click();

    cy.get('.modal').within(() => {
      cy.get('select').eq(0).find('option').eq(1).invoke('val').then((equipmentVal) => {
        expect(equipmentVal, 'at least one equipment item exists').to.be.ok;
        cy.get('select').eq(0).select(equipmentVal);
      });
      cy.get('textarea').type(description);
      if (severity) {
        cy.get('select').eq(1).select(severity);
      }
      cy.contains('button', 'Submit report').click();
    });

    cy.get('.modal').should('not.exist');
  };

  const resolveFault = (description) => {
    cy.visit('/faults');
    cy.contains('tr', description).within(() => {
      cy.contains('button', 'Resolve').click();
    });
    cy.contains('tr', description).within(() => {
      cy.contains(/resolved/i).should('be.visible');
      cy.contains('button', 'Resolve').should('not.exist');
    });
  };

  beforeEach(() => {
    cy.visit('/login');
    cy.get('input[type="email"]').clear().type('admin@example.com');
    cy.get('input[type="password"]').clear().type('Admin@123');
    cy.contains('button', 'Sign in').click();

    cy.url().should('not.include', '/login');
  });

  it('reports a fault, verifies the Reports count, resolves it, and verifies the count again', () => {
    const description = `Cypress fault report ${uniqueTag}`;

    cy.visit('/reports');
    getOpenFaultsCount().then((initialOpenCount) => {
      reportFault(description, 'high');

      cy.contains('tr', description).should('be.visible').within(() => {
        cy.contains(/open/i).should('be.visible');
        cy.contains(/high/i).should('be.visible');
      });

      cy.visit('/reports');
      getOpenFaultsCount().then((countAfterReport) => {
        expect(countAfterReport).to.eq(initialOpenCount + 1);
      });

      resolveFault(description);

      cy.visit('/reports');
      getOpenFaultsCount().then((countAfterResolve) => {
        expect(countAfterResolve).to.eq(initialOpenCount);
      });
    });
  });

  it('keeps the severity chosen when reporting and leaves no open fault behind', () => {
    const description = `Cypress critical fault ${uniqueTag}`;

    cy.visit('/reports');
    getOpenFaultsCount().then((initialOpenCount) => {
      reportFault(description, 'critical');

      cy.contains('tr', description).should('be.visible').within(() => {
        cy.contains(/critical/i).should('be.visible');
      });

      resolveFault(description);

      cy.visit('/reports');
      getOpenFaultsCount().then((finalCount) => {
        expect(finalCount).to.eq(initialOpenCount);
      });
    });
  });
});
