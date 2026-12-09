
describe('Equipment Management E2E Tests', () => {
  const apiUrl = 'http://localhost:3000/api';

  const admin = {
    email: 'admin@example.com',
    password: 'Admin@123'
  };

  const codePrefix = `CYPRESS-EQ-${Date.now()}`;

  let adminToken;
  let equipmentNumber = 0;
  const createdEquipmentIds = [];

  const loginThroughUI = () => {
    cy.visit('/login');

    cy.get('input[type="email"]')
      .clear()
      .type(admin.email);

    cy.get('input[type="password"]')
      .clear()
      .type(admin.password);

    cy.contains('button', 'Sign in').click();

    cy.url().should('not.include', '/login');

    cy.window().then((win) => {
      adminToken = win.localStorage.getItem('equiply_token');

      expect(adminToken).to.exist;
    });
  };

      const apiRequest = (method, path, body, options = {}) => {
    return cy.request({
      method,
      url: `${apiUrl}${path}`,
      headers: {
        Authorization: `Bearer ${adminToken}`
      },
      body,
      ...options
    });
  };

  const createEquipment = () => {
    equipmentNumber += 1;

    const code = `${codePrefix}-${equipmentNumber}`;

    return apiRequest('POST', '/equipment', {
      equipmentCode: code,
      name: `Cypress Equipment ${equipmentNumber}`,
      category: 'Machinery',
      location: 'Workshop',
      description: 'Equipment created during Cypress testing'
    }).then((response) => {
      expect(response.status).to.equal(201);

      const equipment = response.body.data;

      createdEquipmentIds.push(equipment.id);

      return {
        id: equipment.id,
        code
      };
    });
  };

  const readEquipmentTotal = () => {
    cy.visit('/reports');

    return cy.contains('.stat-card', 'Total equipment')
      .find('.stat-value')
      .should(($value) => {
        expect($value.text().trim()).to.match(/^\d+$/);
      })
      .invoke('text')
      .then((value) => Number(value.trim()));
  };

  const expectEquipmentStatus = (code, status) => {
    cy.visit('/equipment');

    cy.contains('tr', code)
      .find('.status')
      .should('have.text', status);
  };

 

  beforeEach(() => {
    loginThroughUI();
  });

  after(() => {
    createdEquipmentIds.forEach((id) => {
      apiRequest('DELETE', `/equipment/${id}`, undefined, {
        failOnStatusCode: false
      });
    });
  });


  it('should display the equipment page', () => {
    cy.visit('/equipment');

    cy.contains('h1', 'Equipment')
      .should('be.visible');

    cy.contains('button', 'Add equipment')
      .should('be.visible');

    cy.get('.table-search input')
      .should('be.visible');

    cy.get('table')
      .should('be.visible');
  });


  it('should create new equipment through the UI', () => {
    const code = `${codePrefix}-UI-${Date.now()}`;

    cy.visit('/equipment');

    cy.contains('button', 'Add equipment').click();

    cy.get('.modal-form input')
      .eq(0)
      .type('Cypress Test Generator');

    cy.get('.modal-form input')
      .eq(1)
      .type(code);

    cy.get('.modal-form input')
      .eq(2)
      .type('Machinery');

    cy.get('.modal-form input')
      .eq(3)
      .type('Workshop');

    cy.get('.modal-form textarea')
      .type('Generator created using Cypress UI testing');

    cy.contains('button', 'Save equipment').click();

    cy.contains('tr', code)
      .should('be.visible');

    cy.contains('Cypress Test Generator')
      .should('be.visible');

    // Confirm that the equipment was saved by the backend.
    apiRequest('GET', '/equipment').then((response) => {
      const rows = response.body.data.rows;

      const created = rows.find(
        (item) => item.equipment_code === code
      );

      expect(created).to.exist;

      if (created) {
        createdEquipmentIds.push(created.id);
      }
    });
  });


  it('should search for equipment by name', () => {
    createEquipment().then((equipment) => {
      cy.visit('/equipment');

      cy.get('.table-search input')
        .type(`Cypress Equipment`);

      cy.contains('tr', equipment.code)
        .should('be.visible');
    });
  });


  it('should update equipment details through the API', () => {
    createEquipment().then((equipment) => {
      const updatedName = 'Updated Cypress Generator';

      apiRequest('PUT', `/equipment/${equipment.id}`, {
        name: updatedName
      }).then((response) => {
        expect(response.status).to.equal(200);
      });

      apiRequest('GET', `/equipment/${equipment.id}`)
        .then((response) => {
          expect(response.body.data.name)
            .to.equal(updatedName);
        });
    });
  });

  it('should update equipment status successfully', () => {
    createEquipment().then((equipment) => {
      apiRequest(
        'PATCH',
        `/equipment/${equipment.id}/status`,
        {
          status: 'under_maintenance',
          reason: 'Cypress status update test'
        }
      ).then((response) => {
        expect(response.status).to.equal(200);
        expect(response.body.data.status)
          .to.equal('under_maintenance');
      });

      expectEquipmentStatus(
        equipment.code,
        'Under Maintenance'
      );
    });
  });

  it('should reject an invalid equipment status transition', () => {
    createEquipment().then((equipment) => {
      apiRequest(
        'PATCH',
        `/equipment/${equipment.id}/status`,
        {
          status: 'under_maintenance'
        }
      ).then((response) => {
        expect(response.status).to.equal(200);
      });

      apiRequest(
        'PATCH',
        `/equipment/${equipment.id}/status`,
        {
          status: 'booked'
        },
        {
          failOnStatusCode: false
        }
      ).then((response) => {
        expect(response.status).to.equal(400);

        expect(response.body.message)
          .to.include('Invalid status transition');
      });
    });
  });


  it('should return equipment availability counts', () => {
    apiRequest('GET', '/equipment/availability')
      .then((response) => {
        expect(response.status).to.equal(200);

        expect(response.body.data)
          .to.be.an('array');

        response.body.data.forEach((item) => {
          expect(item).to.have.property('status');
          expect(item).to.have.property('count');

          expect(Number(item.count)).to.be.at.least(0);
        });
      });
  });

  it('should return 404 when equipment does not exist', () => {
    apiRequest(
      'GET',
      '/equipment/999999999',
      undefined,
      {
        failOnStatusCode: false
      }
    ).then((response) => {
      expect(response.status).to.equal(404);

      expect(response.body.message)
        .to.equal('Equipment not found.');
    });
  });


  it('should update the total equipment count in Reports after creating equipment', () => {
    readEquipmentTotal().then((initialTotal) => {
      const code = `${codePrefix}-REPORT-${Date.now()}`;

      cy.visit('/equipment');

      cy.contains('button', 'Add equipment').click();

      cy.get('.modal-form input')
        .eq(0)
        .type('Cypress Report Generator');

      cy.get('.modal-form input')
        .eq(1)
        .type(code);

      cy.get('.modal-form input')
        .eq(2)
        .type('Machinery');

      cy.get('.modal-form input')
        .eq(3)
        .type('Workshop');

      cy.get('.modal-form textarea')
        .type('Equipment created to test Reports total');

      cy.contains('button', 'Save equipment').click();

      cy.contains('tr', code)
        .should('be.visible');

      readEquipmentTotal().then((updatedTotal) => {
        expect(updatedTotal).to.equal(initialTotal + 1);
      });

      apiRequest('GET', '/equipment').then((response) => {
        const rows = response.body.data.rows;

        const created = rows.find(
          (item) => item.equipment_code === code
        );

        expect(created).to.exist;

        if (created) {
          createdEquipmentIds.push(created.id);
        }
      });
    });
  });
});
