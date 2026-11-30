// cypress/e2e/signin-validation.cy.js

describe('Sign-in validation (invalid emails and weak/invalid passwords)', () => {
  const baseUrl = 'http://localhost:5173';
  const validEmail = 'admin@example.com';
  const validPassword = 'Admin@123';

  const invalidEmails = [
    { label: 'numeric local-part unregistered email', value: '123@gmail.com', nativeInvalid: false },
    { label: 'missing @ symbol', value: '123gmail.com', nativeInvalid: true },
    { label: 'missing domain', value: 'user@', nativeInvalid: true },
    { label: 'missing local-part', value: '@gmail.com', nativeInvalid: true },
    { label: 'double @ symbol', value: 'user@@gmail.com', nativeInvalid: true },
  ];

  const invalidPasswords = [
    { label: 'shorter than 8 characters', value: 'Ab1!xyz' },
    { label: 'missing uppercase letter', value: 'lowercase1!' },
    { label: 'missing lowercase letter', value: 'UPPERCASE1!' },
    { label: 'missing number', value: 'NoNumberPass!' },
    { label: 'missing special character', value: 'NoSpecial123' },
  ];

  beforeEach(() => {
    cy.visit(`${baseUrl}/login`);
  });

  describe('Invalid email validation', () => {
    invalidEmails.forEach(({ label, value, nativeInvalid }) => {
      it(`rejects ${label} (${value})`, () => {
        cy.get('input[type="email"]').clear().type(value);
        cy.get('input[type="password"]').clear().type(validPassword);
        cy.contains('button', 'Sign in').click();

        if (nativeInvalid) {

          cy.get('input[type="email"]').then(($input) => {
            expect($input[0].checkValidity()).to.be.false;
          });
        } else {
          cy.get('.error-box').should('be.visible').and('not.be.empty');
        }

        cy.url().should('include', '/login');
      });
    });
  });

  describe('Invalid password validation', () => {
    invalidPasswords.forEach(({ label, value }) => {
      it(`rejects password ${label} (${value})`, () => {
        cy.get('input[type="email"]').clear().type(validEmail);
        cy.get('input[type="password"]').clear().type(value);
        cy.contains('button', 'Sign in').click();

        cy.get('.error-box').should('be.visible').and('not.be.empty');
        cy.url().should('include', '/login');
      });
    });
  });

  it('allows sign-in with valid credentials', () => {
    cy.get('input[type="email"]').clear().type(validEmail);
    cy.get('input[type="password"]').clear().type(validPassword);
    cy.contains('button', 'Sign in').click();

    cy.url().should('not.include', '/login');
    cy.contains('h1', 'Good to see you').should('be.visible');
  });
});