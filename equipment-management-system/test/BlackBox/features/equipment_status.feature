@R5
Feature: Equipment status
  As a technician
  I want equipment to move only between sensible states
  So that the records reflect what can really be used

  Background:
    Given I am signed in as "technician"

  Scenario Outline: Changing status from <from> to <to> is allowed
    Given equipment "EQ-1" exists with status "<from>"
    When I change the status of "EQ-1" to "<to>" with reason "Routine change"
    Then the response status should be 200
    And equipment "EQ-1" should have status "<to>"
    And the status history for "EQ-1" should have <entries> entries

    Examples:
      | from              | to                | entries |
      | available         | available         | 0       |
      | available         | booked            | 1       |
      | available         | under_maintenance | 1       |
      | available         | out_of_service    | 1       |
      | booked            | available         | 1       |
      | booked            | booked            | 0       |
      | booked            | under_maintenance | 1       |
      | booked            | out_of_service    | 1       |
      | under_maintenance | available         | 1       |
      | under_maintenance | under_maintenance | 0       |
      | under_maintenance | out_of_service    | 1       |
      | out_of_service    | available         | 1       |
      | out_of_service    | under_maintenance | 1       |
      | out_of_service    | out_of_service    | 0       |

  @R8
  Scenario Outline: Changing status from <from> to <to> is refused
    Given equipment "EQ-1" exists with status "<from>"
    When I change the status of "EQ-1" to "<to>" with reason "Routine change"
    Then the response status should be 400
    And the error message should be "Invalid status transition: <from> -> <to>."
    And equipment "EQ-1" should have status "<from>"
    And the status history for "EQ-1" should have 0 entries

    Examples:
      | from              | to     |
      | under_maintenance | booked |
      | out_of_service    | booked |

  @smoke
  Scenario: A status change records who made it and why
    Given equipment "EQ-1" exists with status "available"
    When I change the status of "EQ-1" to "out_of_service" with reason "Dropped on the floor"
    Then the status history for "EQ-1" should end with "available" to "out_of_service" by "technician"
    And the latest status history reason for "EQ-1" should be "Dropped on the floor"

  @R8
  Scenario: An unknown status is rejected
    Given equipment "EQ-1" exists with status "available"
    When I change the status of "EQ-1" to "lost" with reason "Cannot find it"
    Then the response status should be 400
    And the validation details should mention "status"
    And equipment "EQ-1" should have status "available"
