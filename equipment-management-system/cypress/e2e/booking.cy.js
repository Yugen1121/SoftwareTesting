describe('Equipment booking, cancelling and Reports updates', () => {
  const apiUrl = 'http://localhost:3000/api';
  const admin = { email: 'admin@example.com', password: 'Admin@123' };
  const codePrefix = `E2E-BK-${Date.now()}`;
  const overlapMessage = 'Equipment is already booked during that period.';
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

  const hoursFromNow = (hours) => new Date(Date.now() + hours * 60 * 60 * 1000);

  const localDateTime = (hours) => {
    const date = hoursFromNow(hours);
    return new Date(date.getTime() - date.getTimezoneOffset() * 60000).toISOString().slice(0, 16);
  };

  const createEquipment = () => {
    equipmentNumber += 1;
    const code = `${codePrefix}-${equipmentNumber}`;
    const name = `Cypress camera ${code}`;
    return apiRequest('POST', '/equipment', { equipmentCode: code, name, location: 'Lab' })
      .then((response) => ({ id: response.body.data.id, code, name }));
  };

  const readReports = () => {
    visitSignedIn('/reports');
    cy.contains('.stat-card', 'Active bookings')
      .find('.stat-value')
      .should(($value) => {
        expect($value.text().trim()).to.match(/^\d+$/);
      });
    return cy.get('body').then(($body) => {
      const statValue = (label) => Number($body.find(`.stat-card:contains("${label}") .stat-value`).text().trim());
      return { available: statValue('Available equipment'), activeBookings: statValue('Active bookings') };
    });
  };

  const openBookingForm = (equipmentId, startHours, endHours) => {
    visitSignedIn('/bookings');
    cy.contains('button', 'New booking').click();
    cy.get('.modal').within(() => {
      cy.get('select').select(String(equipmentId));
      cy.get('input[type="datetime-local"]').eq(0).type(localDateTime(startHours));
      cy.get('input[type="datetime-local"]').eq(1).type(localDateTime(endHours));
      cy.contains('button', 'Create booking').click();
    });
  };

  const expectEquipmentStatus = (code, status) => {
    visitSignedIn('/equipment');
    cy.contains('tr', code).find('.status').should('have.text', status);
  };

  before(() => {
    cy.request('POST', `${apiUrl}/auth/login`, admin).then((response) => {
      adminToken = response.body.data.token;
      adminUser = response.body.data.user;
    });
  });

  after(() => {
    apiRequest('GET', '/bookings').then((response) => {
      response.body.data
        .filter((booking) => booking.equipment_code.startsWith(codePrefix) && booking.status === 'confirmed')
        .forEach((booking) => apiRequest('DELETE', `/bookings/${booking.id}`));
    });
  });

  it('creates a booking through the form, shows it as confirmed, and increases Active bookings in Reports', () => {
    createEquipment().then((equipment) => {
      readReports().then((initial) => {
        openBookingForm(equipment.id, 24, 26);
        cy.get('.modal').should('not.exist');

        cy.contains('tr', equipment.name).find('.status').should('have.text', 'Confirmed');
        expectEquipmentStatus(equipment.code, 'Available');
        readReports().should('deep.equal', { ...initial, activeBookings: initial.activeBookings + 1 });
      });
    });
  });

  it('marks equipment as booked while a booking is in progress and frees it again when the booking is cancelled', () => {
    createEquipment().then((equipment) => {
      readReports().then((initial) => {
        openBookingForm(equipment.id, -1, 2);
        cy.get('.modal').should('not.exist');

        expectEquipmentStatus(equipment.code, 'Booked');
        readReports().should('deep.equal', {
          available: initial.available - 1,
          activeBookings: initial.activeBookings + 1
        });

        visitSignedIn('/bookings');
        cy.on('window:confirm', (text) => {
          expect(text).to.equal('Cancel this booking?');
          return true;
        });
        cy.contains('tr', equipment.name).contains('button', 'Cancel').click();
        cy.contains('tr', equipment.name).find('.status').should('have.text', 'Cancelled');

        expectEquipmentStatus(equipment.code, 'Available');
        readReports().should('deep.equal', initial);
      });
    });
  });

  it('does not allow a booking that overlaps an existing booking on the same equipment', () => {
    createEquipment().then((equipment) => {
      apiRequest('POST', '/bookings', {
        equipmentId: equipment.id,
        startAt: hoursFromNow(24).toISOString(),
        endAt: hoursFromNow(26).toISOString()
      });

      readReports().then((initial) => {
        openBookingForm(equipment.id, 25, 27);

        cy.get('.modal .error-box').should('have.text', overlapMessage);
        apiRequest('GET', '/bookings').then((response) => {
          expect(response.body.data.filter((booking) => booking.equipment_id === equipment.id)).to.have.length(1);
        });
        readReports().should('deep.equal', initial);
      });
    });
  });
});
