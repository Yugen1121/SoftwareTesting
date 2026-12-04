@R7
Feature: Reporting
  As someone responsible for the lab
  I want summaries of availability, faults and maintenance
  So that I can decide what needs attention

  Background:
    Given the following equipment exists:
      | code    | name         | status            |
      | LAP-001 | Dell Laptop  | available         |
      | LAP-002 | HP Laptop    | available         |
      | OSC-001 | Oscilloscope | booked            |
      | CNC-001 | CNC Mill     | under_maintenance |
      | PRJ-001 | Projector    | out_of_service    |
    And I am signed in as "admin"

  @smoke
  Scenario: The dashboard summary counts equipment by status
    When I view the summary report
    Then the summary should show:
      | total equipment             | 5 |
      | available equipment         | 2 |
      | booked equipment            | 1 |
      | equipment under maintenance | 1 |
      | equipment out of service    | 1 |
      | outstanding faults          | 0 |
      | overdue maintenance         | 0 |
      | active bookings             | 0 |

  @R3 @R4
  Scenario: The summary reflects outstanding faults and overdue maintenance
    Given "user" has reported a fault on "LAP-001" saying "Screen is cracked"
    And "user" has reported a fault on "LAP-002" saying "Battery will not charge"
    And that fault has been marked as "resolved"
    And the following past and future maintenance records exist for "CNC-001":
      | job           | when       | status    |
      | Overdue check | 3 days ago | scheduled |
      | Next service  | in 5 days  | scheduled |
    When I view the summary report
    Then the summary should show:
      | outstanding faults  | 1 |
      | overdue maintenance | 1 |

  @R2
  Scenario: The summary counts only bookings that are still active
    Given "user" has booked "LAP-001" from "tomorrow 09:00" to "tomorrow 10:00"
    And "user" has booked "LAP-002" from "tomorrow 09:00" to "tomorrow 10:00"
    When I cancel that booking
    And I view the summary report
    Then the summary should show:
      | active bookings | 1 |

  @R4
  Scenario: Maintenance activity is grouped by status
    Given the following past and future maintenance records exist for "CNC-001":
      | job    | when       | status    |
      | First  | 3 days ago | completed |
      | Second | in 2 days  | scheduled |
      | Third  | in 4 days  | scheduled |
    When I view the maintenance activity report
    Then the counts by status should be:
      | status    | count |
      | completed | 1     |
      | scheduled | 2     |

  Scenario: Maintenance activity is empty when no work has been recorded
    When I view the maintenance activity report
    Then the counts by status should be:
      | status | count |

  @R4 @R5
  Scenario: Reports follow a maintenance job from scheduling to completion
    Given "calibration" maintenance is already scheduled on "LAP-001" for "tomorrow 09:00"
    When I view the summary report
    Then the summary should show:
      | available equipment         | 1 |
      | equipment under maintenance | 2 |
    When I mark that job as "completed"
    And I view the summary report
    Then the summary should show:
      | available equipment         | 2 |
      | equipment under maintenance | 1 |
    When I view the maintenance activity report
    Then the counts by status should be:
      | status    | count |
      | completed | 1     |

  @R1
  Scenario: Any signed-in user can see equipment availability
    Given I am signed in as "user"
    When I view equipment availability
    Then the counts by status should be:
      | status            | count |
      | available         | 2     |
      | booked            | 1     |
      | under_maintenance | 1     |
      | out_of_service    | 1     |

  @R6 @known-defect @DEF-57
  Scenario Outline: Manager can view the <report> report
    Given I am signed in as "manager"
    When I send a GET request to "/api/reports/<path>"
    Then the response status should be 200

    Examples:
      | report               | path                 |
      | summary              | summary              |
      | maintenance activity | maintenance-activity |

  @R6 @known-defect @DEF-57
  Scenario Outline: Technician cannot view the <report> report
    Given I am signed in as "technician"
    When I send a GET request to "/api/reports/<path>"
    Then the response status should be 403

    Examples:
      | report               | path                 |
      | summary              | summary              |
      | maintenance activity | maintenance-activity |
