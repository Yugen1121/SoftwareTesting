@R2
Feature: Equipment booking
  As a registered user
  I want to reserve equipment for a period of time
  So that I can rely on it being available when I need it

  Background:
    Given the following equipment exists:
      | code    | name        | location     | status    |
      | LAP-001 | Dell Laptop | Store Room A | available |
    And I am signed in as "user"

  @smoke
  Scenario: User books available equipment for a future period
    When I book "LAP-001" from "tomorrow 09:00" to "tomorrow 17:00" for "Project work"
    Then the response status should be 201
    And the booking status should be "confirmed"
    And equipment "LAP-001" should have status "available"

  Scenario: Overlapping booking is refused
    Given "user2" has booked "LAP-001" from "tomorrow 09:00" to "tomorrow 12:00"
    When I book "LAP-001" from "tomorrow 11:00" to "tomorrow 13:00"
    Then the response status should be 409
    And the error message should contain "already booked"

  Scenario: Back-to-back bookings are allowed
    Given "user2" has booked "LAP-001" from "tomorrow 09:00" to "tomorrow 12:00"
    When I book "LAP-001" from "tomorrow 12:00" to "tomorrow 14:00"
    Then the response status should be 201

  @R5
  Scenario: A booking that starts now marks the equipment as booked
    When I book "LAP-001" from "1 hour ago" to "in 1 hour"
    Then the response status should be 201
    And equipment "LAP-001" should have status "booked"

  @R5
  Scenario Outline: Equipment that is <status> cannot be booked
    Given equipment "CNC-001" exists with status "<status>"
    When I book "CNC-001" from "tomorrow 09:00" to "tomorrow 10:00"
    Then the response status should be 409
    And the error message should be "Equipment is not currently available."

    Examples:
      | status            |
      | under_maintenance |
      | out_of_service    |

  @R6
  Scenario: User sees only their own bookings
    Given I have booked "LAP-001" from "tomorrow 09:00" to "tomorrow 10:00"
    And "user2" has booked "LAP-001" from "tomorrow 11:00" to "tomorrow 12:00"
    When I list the bookings
    Then I should see 1 booking, all made by "user"

  @R6
  Scenario: Manager sees everyone's bookings
    Given "user" has booked "LAP-001" from "tomorrow 09:00" to "tomorrow 10:00"
    And "user2" has booked "LAP-001" from "tomorrow 11:00" to "tomorrow 12:00"
    And I am signed in as "manager"
    When I list the bookings
    Then I should see 2 bookings

  Scenario: User reschedules their own booking
    Given I have booked "LAP-001" from "tomorrow 09:00" to "tomorrow 10:00"
    When I reschedule that booking to run from "tomorrow 14:00" to "tomorrow 15:00"
    Then the response status should be 200
    And the booking should start at "tomorrow 14:00"

  Scenario: Rescheduling onto another reservation is refused
    Given "user2" has booked "LAP-001" from "tomorrow 11:00" to "tomorrow 12:00"
    And I have booked "LAP-001" from "tomorrow 09:00" to "tomorrow 10:00"
    When I reschedule that booking to run from "tomorrow 11:30" to "tomorrow 12:30"
    Then the response status should be 409
    And the error message should be "Updated booking conflicts with another reservation."

  @R6
  Scenario: User cannot reschedule another user's booking
    Given "user2" has booked "LAP-001" from "tomorrow 09:00" to "tomorrow 10:00"
    When I reschedule that booking to run from "tomorrow 14:00" to "tomorrow 15:00"
    Then the response status should be 403
    And the error message should be "You can only modify your own bookings."

  @R6
  Scenario: User cannot cancel another user's booking
    Given "user2" has booked "LAP-001" from "tomorrow 09:00" to "tomorrow 10:00"
    When I cancel that booking
    Then the response status should be 403
    And the error message should be "You can only cancel your own bookings."

  @R5
  Scenario: Cancelling a current booking frees the equipment
    Given I have booked "LAP-001" from "1 hour ago" to "in 1 hour"
    And equipment "LAP-001" should have status "booked"
    When I cancel that booking
    Then the response status should be 200
    And the booking status should be "cancelled"
    And equipment "LAP-001" should have status "available"
    And the status history for "LAP-001" should end with "booked" to "available" by "user"

  Scenario: A cancelled time slot can be booked again
    Given I have booked "LAP-001" from "tomorrow 09:00" to "tomorrow 10:00"
    When I cancel that booking
    And I book "LAP-001" from "tomorrow 09:00" to "tomorrow 10:00"
    Then the response status should be 201

  Scenario: A cancelled booking cannot be cancelled again
    Given I have booked "LAP-001" from "tomorrow 09:00" to "tomorrow 10:00"
    When I cancel that booking
    And I cancel that booking
    Then the response status should be 409
    And the error message should be "Booking is not active."

  @R5 @known-defect @DEF-15
  Scenario: A booking that starts now is recorded in the status history
    When I book "LAP-001" from "1 hour ago" to "in 1 hour"
    Then the status history for "LAP-001" should end with "available" to "booked" by "user"

  @R5 @known-defect @DEF-21
  Scenario: Moving a booking so that it covers now marks the equipment as booked
    Given I have booked "LAP-001" from "tomorrow 09:00" to "tomorrow 10:00"
    When I reschedule that booking to run from "1 hour ago" to "in 1 hour"
    Then the response status should be 200
    And equipment "LAP-001" should have status "booked"

  @R5 @known-defect @DEF-18
  Scenario: Equipment is available again once its booking has ended
    Given a booking of "LAP-001" by "user" ended an hour ago and left it marked as booked
    Then equipment "LAP-001" should have status "available"

  @needs-clarification @DEF-19
  Scenario: A booking entirely in the past is rejected
    When I book "LAP-001" from "2 days ago" to "1 day ago"
    Then the response status should be 400

  @needs-clarification @DEF-20
  Scenario: A free future slot can be booked while the equipment is in use now
    Given "user2" has booked "LAP-001" from "1 hour ago" to "in 1 hour"
    When I book "LAP-001" from "in 3 days" to "in 4 days"
    Then the response status should be 201

  @R6 @needs-clarification @DEF-16
  Scenario: Technician cannot cancel a user's booking
    Given "user2" has booked "LAP-001" from "tomorrow 09:00" to "tomorrow 10:00"
    And I am signed in as "technician"
    When I cancel that booking
    Then the response status should be 403
