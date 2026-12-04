@R1
Feature: Equipment inventory
  As a manager of the lab
  I want to keep accurate records of equipment
  So that people can find what is available and where it is

  @smoke
  Scenario: Manager adds a new item of equipment
    Given I am signed in as "manager"
    When I add equipment with:
      | equipmentCode | MIC-001     |
      | name          | Microscope  |
      | location      | Biology Lab |
    Then the response status should be 201
    And equipment "MIC-001" should be recorded with:
      | name     | Microscope  |
      | location | Biology Lab |
      | status   | available   |

  @R8
  Scenario: Duplicate equipment code is rejected
    Given equipment "MIC-001" exists with status "available"
    And I am signed in as "manager"
    When I add equipment with:
      | equipmentCode | MIC-001     |
      | name          | Microscope  |
      | location      | Biology Lab |
    Then the response status should be 409
    And the error message should be "A record with that unique value already exists."

  Scenario Outline: Searching equipment with "<query>"
    Given the following equipment exists:
      | code    | name          | location        | status    | category    |
      | LAP-001 | Dell Laptop   | Store Room A    | available | Computing   |
      | LAP-002 | Lenovo Laptop | Lab 2           | booked    | Computing   |
      | OSC-001 | Oscilloscope  | Electronics Lab | available | Electronics |
    And I am signed in as "user"
    When I search equipment with "<query>"
    Then the equipment results should be "<matches>"

    Examples:
      | query                          | matches          |
      | search=laptop                  | LAP-001, LAP-002 |
      | search=OSC                     | OSC-001          |
      | status=available               | LAP-001, OSC-001 |
      | location=lab                   | LAP-002, OSC-001 |
      | category=electronics           | OSC-001          |
      | search=laptop&status=available | LAP-001          |
      | search=projector               |                  |

  Scenario Outline: Results are split into pages
    Given 25 pieces of equipment exist
    And I am signed in as "user"
    When I search equipment with "<query>"
    Then page <page> should hold <shown> of 25 items

    Examples:
      | query           | page | shown |
      | page=1          | 1    | 20    |
      | page=2          | 2    | 5     |
      | limit=10&page=3 | 3    | 5     |
      | limit=500       | 1    | 25    |

  Scenario: Manager updates equipment details
    Given equipment "MIC-001" exists with status "available"
    And I am signed in as "manager"
    When I update equipment "MIC-001" with:
      | name     | Electron Microscope |
      | location | Physics Lab         |
    Then the response status should be 200
    And equipment "MIC-001" should be recorded with:
      | name     | Electron Microscope |
      | location | Physics Lab         |

  Scenario: Admin deletes equipment that has no history
    Given equipment "MIC-001" exists with status "available"
    And I am signed in as "admin"
    When I delete equipment "MIC-001"
    Then the response status should be 200
    And equipment "MIC-001" should no longer exist

  @R8
  Scenario: Equipment with bookings cannot be deleted
    Given equipment "MIC-001" exists with status "available"
    And "user" has booked "MIC-001" from "tomorrow 09:00" to "tomorrow 10:00"
    And I am signed in as "admin"
    When I delete equipment "MIC-001"
    Then the response status should be 409
    And the error message should be "This record cannot be deleted because other records depend on it."
    And equipment "MIC-001" should still exist

  @R8
  Scenario: Viewing equipment that does not exist
    Given I am signed in as "user"
    When I view equipment with id "999999"
    Then the response status should be 404
    And the error message should be "Equipment not found."

  @known-defect @DEF-24
  Scenario: A percent sign in a search is matched literally
    Given the following equipment exists:
      | code    | name              | location |
      | PRS-001 | 100% Cotton Press | Workshop |
      | LAP-001 | Dell Laptop       | Lab 2    |
    And I am signed in as "user"
    When I search equipment with "search=%25"
    Then the equipment results should be "PRS-001"

  @known-defect @DEF-07
  Scenario: A page size of zero is raised to the minimum of one
    Given 3 pieces of equipment exist
    And I am signed in as "user"
    When I search equipment with "limit=0"
    Then page 1 should hold 1 of 3 items
