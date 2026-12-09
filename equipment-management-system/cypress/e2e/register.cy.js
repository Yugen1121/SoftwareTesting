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

  describe('Register', () => {
    beforeEach(() => {
      cy.visit(`${baseUrl}/register`);
    });

    describe('Invalid email validation', () => {
      invalidEmails.forEach(({ label, value, nativeInvalid }) => {
        it(`rejects ${label} (${value})`, () => {
          fillRegisterForm(value, validPassword);

          if (nativeInvalid) {
            cy.get('input[type="email"]').then(($input) => {
              expect($input[0].checkValidity()).to.be.false;
            });
          } else {
            cy.get('.error-box').should('be.visible').and('not.be.empty');
          }

          cy.url().should('include', '/register');
        });
      });
    });

    describe('Invalid password validation', () => {
      invalidPasswords.forEach(({ label, value }) => {
        it(`rejects password ${label} (${value})`, () => {
          fillRegisterForm(uniqueEmail('password'), value);

          cy.get('.error-box').should('be.visible').and('not.be.empty');
          cy.url().should('include', '/register');
        });
      });
    });

    it('rejects an email that is already registered', () => {
      const email = uniqueEmail('duplicate');
      cy.request('POST', `${apiUrl}/auth/register`, { fullName, email, password: validPassword });

      fillRegisterForm(email, validPassword);

      cy.get('.error-box').should('have.text', 'Email is already registered.');
      cy.url().should('include', '/register');
    });

    it('registers with a valid email and password and can then sign in', () => {
      const email = uniqueEmail('valid');

      fillRegisterForm(email, validPassword);

      cy.url().should('include', '/login');
      signIn(email, validPassword);
      cy.contains('h1', 'Good to see you').should('be.visible');
    });
  });

  describe('Sign-out', () => {
    it('removes the user details and sends the user back to sign in', () => {
      cy.viewport(1280, 900);
      signIn('admin@example.com', 'Admin@123');
      cy.window().its('localStorage.equiply_token').should('exist');

      cy.get('button[title="Sign out"]').click();

      cy.url().should('include', '/login');
      cy.window().then((win) => {
        expect(win.localStorage.getItem('equiply_token')).to.be.null;
        expect(win.localStorage.getItem('equiply_user')).to.be.null;
      });

      cy.visit(`${baseUrl}/bookings`);
      cy.url().should('include', '/login');
    });
  });
});
