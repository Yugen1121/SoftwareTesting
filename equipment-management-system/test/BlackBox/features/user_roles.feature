Feature: User roles and access
  As the owner of the system
  I want each kind of user to do only what their role allows
  So that records cannot be changed by the wrong people

  Scenario Outline: Who may <action>
    When each kind of caller tries to "<action>"
    Then access is anonymous <anonymous>, user <user>, technician <technician>, manager <manager> and admin <admin>

    Examples:
      | action                               | anonymous | user    | technician | manager | admin   |
      | list users                           | refused   | refused | refused    | allowed | allowed |
      | list equipment                       | refused   | allowed | allowed    | allowed | allowed |
      | view availability                    | refused   | allowed | allowed    | allowed | allowed |
      | view an item                         | refused   | allowed | allowed    | allowed | allowed |
      | add equipment                        | refused   | refused | refused    | allowed | allowed |
      | update equipment                     | refused   | refused | refused    | allowed | allowed |
      | change equipment status              | refused   | refused | allowed    | allowed | allowed |
      | delete equipment                     | refused   | refused | refused    | refused | allowed |
      | list bookings                        | refused   | allowed | allowed    | allowed | allowed |
      | create a booking                     | refused   | allowed | allowed    | allowed | allowed |
      | change another user's booking        | refused   | refused | any        | allowed | allowed |
      | cancel another user's booking        | refused   | refused | any        | allowed | allowed |
      | report a fault                       | refused   | allowed | allowed    | allowed | allowed |
      | list faults                          | refused   | refused | allowed    | allowed | allowed |
      | update a fault                       | refused   | refused | allowed    | allowed | allowed |
      | list maintenance                     | refused   | refused | allowed    | allowed | allowed |
      | schedule maintenance                 | refused   | refused | refused    | allowed | allowed |
      | update maintenance                   | refused   | refused | allowed    | allowed | allowed |
      | view the summary report              | refused   | refused | any        | any     | allowed |
      | view the maintenance activity report | refused   | refused | any        | any     | allowed |

  @smoke
  Scenario: A new person registers and signs in
    When I register with full name "Jamie Rivers", email "jamie@example.com" and password "Passw0rd!Test"
    Then the response status should be 201
    When I sign in with email "jamie@example.com" and password "Passw0rd!Test"
    Then I should receive a token for a "user"

  @smoke
  Scenario: Public registration cannot grant the admin role
    When I register asking for the role "admin"
    Then the response status should be 201
    And the account "sneaky@example.com" should have the role "user"

  Scenario: The same email cannot be registered twice
    Given a registered account "jamie@example.com" with password "Passw0rd!Test"
    When I register with full name "Jamie Again", email "jamie@example.com" and password "Passw0rd!Test"
    Then the response status should be 409
    And the error message should be "Email is already registered."

  Scenario: A password without enough variety is refused at registration
    When I register with full name "Jamie Rivers", email "jamie@example.com" and password "abcdefghijkl"
    Then the response status should be 400
    And the error message should contain "Password must be at least 8 characters"

  Scenario Outline: Signing in with <problem> is refused
    Given a registered account "jamie@example.com" with password "Passw0rd!Test"
    When I sign in with email "<email>" and password "<password>"
    Then the response status should be 401
    And the error message should be "Invalid email or password."

    Examples:
      | problem             | email             | password      |
      | the wrong password  | jamie@example.com | Wr0ng!Passwrd |
      | an unknown email    | nobody@example.com | Passw0rd!Test |

  Scenario: A request without a token is rejected
    Given I am not signed in
    When I send a GET request to "/api/equipment"
    Then the response status should be 401
    And the error message should be "Authentication token required."

  Scenario: A tampered token is rejected
    Given I am signed in as "admin"
    And my token has been tampered with
    When I send a GET request to "/api/equipment"
    Then the response status should be 401
    And the error message should be "Invalid or expired authentication token."

  Scenario: A deactivated account's token stops working
    Given I am signed in as "user"
    And my account has been deactivated
    When I send a GET request to "/api/equipment"
    Then the response status should be 401
    And the error message should be "User account is unavailable."

  Scenario: The user list never exposes passwords
    Given I am signed in as "admin"
    When I send a GET request to "/api/users"
    Then the user list should not expose any password

  @known-defect
  Scenario: A new database has every role the system relies on
    Then a freshly migrated database should have the roles "admin, manager, technician, user"

  @known-defect
  Scenario: A wrong password that breaks the password rules is still just wrong
    Given a registered account "jamie@example.com" with password "Passw0rd!Test"
    When I sign in with email "jamie@example.com" and password "wrongpassword"
    Then the response status should be 401

  @known-defect
  Scenario: A password longer than can be stored faithfully is refused
    When I register with a password longer than 72 bytes
    Then the response status should be 400
