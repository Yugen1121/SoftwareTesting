@R3
Feature: Fault reporting
  As someone who uses the equipment
  I want to report faults and follow them to resolution
  So that broken equipment gets repaired

  Background:
    Given equipment "MIC-001" exists with status "available"

  @smoke
  Scenario: User reports a fault with a severity
    Given I am signed in as "user"
    When I report a fault on "MIC-001" saying "Lens is cracked" with severity "high"
    Then the response status should be 201
    And the fault status should be "open"
    And the fault severity should be "high"
    And the fault should be recorded as reported by "user"

  Scenario: Severity defaults to medium
    Given I am signed in as "user"
    When I report a fault on "MIC-001" saying "Lamp flickers"
    Then the response status should be 201
    And the fault severity should be "medium"

  @R8
  Scenario: A fault for unknown equipment is rejected
    Given I am signed in as "user"
    When I report a fault on equipment that does not exist
    Then the response status should be 404
    And the error message should be "Equipment not found."
    And 0 faults should be recorded

  @R8
  Scenario Outline: A fault with an invalid <field> is rejected
    Given I am signed in as "user"
    When I report a fault on "MIC-001" saying "<description>" with severity "<severity>"
    Then the response status should be 400
    And the validation details should mention "<field>"
    And 0 faults should be recorded

    Examples:
      | field       | description     | severity |
      | description | bad             | low      |
      | severity    | Lens is cracked | urgent   |

  Scenario: Technician lists the open faults
    Given "user" has reported a fault on "MIC-001" saying "Lens is cracked"
    And "user" has reported a fault on "MIC-001" saying "Lamp flickers"
    And that fault has been marked as "resolved"
    And I am signed in as "technician"
    When I list the faults with status "open"
    Then the response status should be 200
    And the faults listed should be "Lens is cracked"

  Scenario: Technician is assigned a fault and resolves it
    Given "user" has reported a fault on "MIC-001" saying "Lens is cracked"
    And I am signed in as "technician"
    When I assign that fault to "technician"
    Then the response status should be 200
    And the fault should be assigned to "technician"
    When I mark that fault as "in_progress"
    Then the fault status should be "in_progress"
    When I mark that fault as "resolved"
    Then the fault status should be "resolved"
    And the fault should record when it was resolved

  Scenario: Reopening a resolved fault clears its resolved date
    Given "user" has reported a fault on "MIC-001" saying "Lens is cracked"
    And that fault has been marked as "resolved"
    And I am signed in as "technician"
    When I mark that fault as "open"
    Then the fault status should be "open"
    And the fault should have no resolved date

  @R6
  Scenario: A fault cannot be assigned to an ordinary user
    Given "user" has reported a fault on "MIC-001" saying "Lens is cracked"
    And I am signed in as "manager"
    When I assign that fault to "user2"
    Then the response status should be 400
    And the error message should be "Faults can only be assigned to a technician, manager or admin."
