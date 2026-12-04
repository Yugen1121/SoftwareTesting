@R4
Feature: Maintenance management
  As a manager of the lab
  I want to schedule maintenance and see what is overdue
  So that equipment is kept safe and in working order

  Background:
    Given equipment "CNC-001" exists with status "available"
    And I am signed in as "manager"

  @smoke
  Scenario: Manager schedules maintenance and assigns a technician
    When I schedule "calibration" maintenance on "CNC-001" for "tomorrow 09:00" assigned to "technician"
    Then the response status should be 201
    And the job status should be "scheduled"
    And the job should be assigned to "technician"

  @R5
  Scenario: Scheduling maintenance takes the equipment out of use
    When I schedule "calibration" maintenance on "CNC-001" for "tomorrow 09:00"
    Then equipment "CNC-001" should have status "under_maintenance"
    And the status history for "CNC-001" should end with "available" to "under_maintenance" by "manager"
    And the latest status history reason for "CNC-001" should be "Maintenance scheduled"
    Given I am signed in as "user"
    When I book "CNC-001" from "tomorrow 13:00" to "tomorrow 14:00"
    Then the response status should be 409

  Scenario: Overdue maintenance is identified
    Given the following past and future maintenance records exist for "CNC-001":
      | job           | when       | status      |
      | Overdue check | 3 days ago | scheduled   |
      | Late repair   | 2 days ago | in_progress |
      | Next service  | in 5 days  | scheduled   |
    When I list the overdue maintenance
    Then the overdue jobs should be "Overdue check, Late repair"

  Scenario: Completed and cancelled maintenance is never overdue
    Given the following past and future maintenance records exist for "CNC-001":
      | job            | when       | status    |
      | Finished check | 3 days ago | completed |
      | Dropped repair | 2 days ago | cancelled |
    When I list the overdue maintenance
    Then the overdue jobs should be ""

  @R5
  Scenario: Technician completes maintenance and the equipment returns to service
    Given "calibration" maintenance is already scheduled on "CNC-001" for "tomorrow 09:00"
    And I am signed in as "technician"
    When I mark that job as "completed"
    Then the response status should be 200
    And the job status should be "completed"
    And the job should record when it was completed
    And equipment "CNC-001" should have status "available"
    And the status history for "CNC-001" should end with "under_maintenance" to "available" by "technician"
    And the latest status history reason for "CNC-001" should be "Maintenance completed"

  @R5
  Scenario: Cancelling maintenance returns the equipment to service
    Given "calibration" maintenance is already scheduled on "CNC-001" for "tomorrow 09:00"
    When I mark that job as "cancelled"
    Then the response status should be 200
    And equipment "CNC-001" should have status "available"
    And the latest status history reason for "CNC-001" should be "Maintenance cancelled"

  @R5
  Scenario: Equipment stays out of use while maintenance is in progress
    Given "calibration" maintenance is already scheduled on "CNC-001" for "tomorrow 09:00"
    When I mark that job as "in_progress"
    Then the job status should be "in_progress"
    And equipment "CNC-001" should have status "under_maintenance"

  @R5
  Scenario: Equipment returns to service only when every job is finished
    Given "calibration" maintenance is already scheduled on "CNC-001" for "tomorrow 09:00"
    And "repair" maintenance is already scheduled on "CNC-001" for "in 3 days"
    When I mark the "calibration" job as "completed"
    Then equipment "CNC-001" should have status "under_maintenance"
    When I mark the "repair" job as "completed"
    Then equipment "CNC-001" should have status "available"

  Scenario: Maintenance can be scheduled for today
    When I schedule "calibration" maintenance on "CNC-001" for "today 09:00"
    Then the response status should be 201

  @R8
  Scenario: Maintenance cannot be scheduled for a past date
    When I schedule "calibration" maintenance on "CNC-001" for "yesterday 09:00"
    Then the response status should be 400
    And the error message should be "Maintenance cannot be scheduled for a past date."
    And 0 maintenance records should exist
    And equipment "CNC-001" should have status "available"

  @R8
  Scenario: Maintenance cannot be moved into the past
    Given "calibration" maintenance is already scheduled on "CNC-001" for "tomorrow 09:00"
    When I move that job to "yesterday 09:00"
    Then the response status should be 400
    And the error message should be "Maintenance cannot be scheduled for a past date."

  @R5 @needs-clarification @DEF-02
  Scenario: Equipment stays in use until future maintenance begins
    When I schedule "calibration" maintenance on "CNC-001" for "in 30 days"
    Then equipment "CNC-001" should have status "available"

  @R6 @needs-clarification @DEF-37
  Scenario: Technician cannot complete a job assigned to a colleague
    Given "calibration" maintenance on "CNC-001" is assigned to "technician2"
    And I am signed in as "technician"
    When I mark that job as "completed"
    Then the response status should be 403
