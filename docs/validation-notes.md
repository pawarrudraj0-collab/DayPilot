# DayPilot V1 Real-World Validation Notes

> Use this document to record actual observations from personal daily routine use and fellow student testing. Do not add synthetic or placeholder results.

## 1. Personal Daily Routine Log

| Date | Routine Scenario (Classes / Commute / Study / Workouts / Sleep) | What Worked | Friction / Bugs Observed | Follow-up Action |
| ---- | -------------------------------------------------------------- | ----------- | ------------------------ | ---------------- |
|      |                                                                |             |                          |                  |

## 2. Student Tester Feedback

- **Tester / Context**: *(e.g. undergrad CS student, Android 14)*
- **Onboarding & Setup**:
- **Today Timeline & `+15m Late` Preview**:
- **Task Creation & Conflicts**:
- **Top Requested Improvement**:

## 3. Physical Android Device Verification Checklist

- [ ] **Local Notifications**:
  - [ ] Notification channel (`daypilot-reminders`) appears in Android App Info.
  - [ ] Upcoming block reminder fires at scheduled `start_at` within 48h horizon.
  - [ ] `Mark Complete` and `Snooze 15m` actions update SQLite state from the notification shade.
  - [ ] Blocks inside overnight quiet hours (`quietStart`–`quietEnd`) do not trigger notifications.
- [ ] **Battery Optimization & Reboot**:
  - [ ] Verified behavior under Android Doze / Battery Optimization (Unrestricted vs Optimized).
  - [ ] Rebooted device and confirmed opening DayPilot re-reconciles upcoming 48h reminders.
- [ ] **Airplane-Mode Offline Sync**:
  - [ ] Created/edited/completed tasks while in Airplane Mode.
  - [ ] Confirmed `sync_queue` retains pending operations across app restart.
  - [ ] Reconnected network, tapped **Sync Now**, and verified outbox drained cleanly without losing local edits.
