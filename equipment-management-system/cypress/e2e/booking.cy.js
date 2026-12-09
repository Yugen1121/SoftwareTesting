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
});
