describe('Register validation and sign-out', () => {
  const baseUrl = 'http://localhost:5173';
  const apiUrl = 'http://localhost:3000/api';
  const fullName = 'Cypress Tester';
  const validPassword = 'Register@123';
  const uniqueEmail = (tag) => `cypress.${tag}.${Date.now()}@example.com`;

  const invalidEmails = [
    { label: 'missing @ symbol', value: 'cypressexample.com', nativeInvalid: true },
    { label: 'missing domain', value: 'cypress@', nativeInvalid: true },
    { label: 'missing local-part', value: '@example.com', nativeInvalid: true },
    { label: 'double @ symbol', value: 'cypress@@example.com', nativeInvalid: true },
    { label: 'domain without a dot', value: 'cypress@localhost', nativeInvalid: false },
  ];

  const invalidPasswords = [
    { label: 'shorter than 10 characters', value: 'Ab1!xyz' },
    { label: 'missing uppercase letter', value: 'lowercase12!' },
    { label: 'missing lowercase letter', value: 'UPPERCASE12!' },
    { label: 'missing number', value: 'NoNumberPass!' },
    { label: 'missing special character', value: 'NoSpecial1234' },
  ];

  const fillRegisterForm = (email, password) => {
    cy.contains('label', 'Full name').find('input').clear().type(fullName);
    cy.get('input[type="email"]').clear().type(email);
    cy.get('input[type="password"]').clear().type(password);
    cy.contains('button', 'Create account').click();
  };

  const signIn = (email, password) => {
    cy.visit(`${baseUrl}/login`);
    cy.get('input[type="email"]').clear().type(email);
    cy.get('input[type="password"]').clear().type(password);
    cy.contains('button', 'Sign in').click();
    cy.url().should('not.include', '/login');
  };
});
