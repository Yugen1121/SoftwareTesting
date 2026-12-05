Feature: Data management
  As someone relying on the records
  I want bad data refused, errors explained and good data kept
  So that the system can be trusted

  Scenario Outline: Invalid input to <url> is rejected because of <field>
    Given I am signed in as "admin"
    When I submit a POST request to "<url>" with "<body>"
    Then the response status should be 400
    And the validation details should mention "<field>"
    And nothing new should have been saved

    Examples:
      | url                | field           | body                                                                                    |
      | /api/equipment     | equipmentCode   | {'name':'Drill','location':'Lab'}                                                       |
      | /api/equipment     | location        | {'equipmentCode':'DRL-1','name':'Drill'}                                                |
      | /api/bookings      | endAt           | {'equipmentId':ITEM,'startAt':'2031-01-02T10:00:00Z','endAt':'2031-01-02T09:00:00Z'}    |
      | /api/bookings      | startAt         | {'equipmentId':ITEM,'startAt':'soon','endAt':'2031-01-02T09:00:00Z'}                    |
      | /api/faults        | description     | {'equipmentId':ITEM,'description':'bad'}                                                |
      | /api/faults        | severity        | {'equipmentId':ITEM,'description':'Broken screen','severity':'urgent'}                  |
      | /api/maintenance   | maintenanceType | {'equipmentId':ITEM,'scheduledAt':'2031-01-02T09:00:00Z'}                               |
      | /api/maintenance   | equipmentId     | {'equipmentId':-1,'maintenanceType':'check','scheduledAt':'2031-01-02T09:00:00Z'}       |
      | /api/auth/register | email           | {'fullName':'Valid Person','email':'not-an-email','password':'Passw0rd!Test'}           |
      | /api/auth/register | password        | {'fullName':'Valid Person','email':'person@example.com','password':'short'}             |

  Scenario: Unknown fields are ignored
    Given I am signed in as "admin"
    When I submit a POST request to "/api/equipment" with "{'equipmentCode':'DRL-1','name':'Drill','location':'Lab','status':'out_of_service','colour':'red'}"
    Then the response status should be 201
    And equipment "DRL-1" should have status "available"

  Scenario Outline: A <status> error uses the standard format
    Given I am signed in as "<who>"
    When I send a GET request to "<url>"
    Then the response status should be <status>
    And the response should use the standard error format
    And the error message should be "<message>"

    Examples:
      | who   | url                  | status | message                                          |
      | user  | /api/users           | 403    | You do not have permission to perform this action. |
      | user  | /api/equipment/999999 | 404   | Equipment not found.                             |
      | user  | /api/equipment/abc   | 400    | The supplied data is invalid.                    |
      | user  | /api/nothing         | 404    | Route not found: GET /api/nothing                |

  Scenario: Malformed JSON is rejected without saving anything
    Given I am signed in as "admin"
    When I send malformed JSON to "/api/equipment"
    Then the response status should be 400
    And the response should use the standard error format
    And nothing new should have been saved

  @smoke
  Scenario: Data persists after the application restarts
    Given I am signed in as "manager"
    When I add equipment with:
      | equipmentCode | MIC-001     |
      | name          | Microscope  |
      | location      | Biology Lab |
    And the application is restarted
    Then equipment "MIC-001" should be recorded with:
      | name     | Microscope  |
      | location | Biology Lab |
