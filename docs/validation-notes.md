# DayPilot V1 + V2 Real-World Validation Notes

> Record actual observations from personal daily routine use and fellow student testing here. Do not add synthetic metrics, fabricated users, or placeholder testimonials.

## 1. Personal Daily Routine Log

| Date | Routine Scenario (Classes / Commute / Study / Workouts / Sleep) | What Worked | Friction / Bugs Observed | Follow-up Action |
| ---- | -------------------------------------------------------------- | ----------- | ------------------------ | ---------------- |
|      |                                                                |             |                          |                  |

## 2. Student Tester Feedback

- **Tester Context**: *(e.g., major, year, Android device model & OS version)*
- **Onboarding & Routine Setup**:
- **Today Timeline & `+15m Late` Preview**:
- **AI Quick Capture & Deterministic Gate**:
- **Task Creation & Conflicts**:
- **Top Friction Point / Requested Improvement**:

## 3. Physical Android Device Verification Checklist

- [ ] **Build & Runtime**:
  - [ ] Installed EAS `development` or `preview` APK (`com.daypilot.mobile`) on physical Android device.
  - [ ] Connected phone to FastAPI via USB (`adb reverse tcp:8000 tcp:8000` + `http://localhost:8000`), LAN IP (`http://<LAN-IP>:8000`), or hosted HTTPS URL.
  - [ ] Verified `/v1/health/ready` returns `status: "ok"` and tapped **Test API Connection** in Settings (`Connected`).
- [ ] **Local Notifications**:
  - [ ] `POST_NOTIFICATIONS` permission granted on Android 13+.
  - [ ] Notification channel (`daypilot-reminders`) visible in Android App Info.
  - [ ] Upcoming block reminder fires at scheduled `start_at` within 48h horizon.
  - [ ] `Mark Complete` and `Snooze 15m` actions update SQLite state from the notification shade.
  - [ ] Blocks inside overnight quiet hours (`quietStart`–`quietEnd`) do not trigger notifications.
- [ ] **Battery Optimization & Reboot**:
  - [ ] Tested under Android Doze / Battery Optimization (Unrestricted vs Optimized).
  - [ ] Rebooted device and confirmed opening DayPilot re-reconciles upcoming 48h reminders.
- [ ] **Airplane-Mode Offline Sync & Conflicts**:
  - [ ] Created/edited/completed tasks while in Airplane Mode.
  - [ ] Confirmed `sync_queue` retains pending operations across app restart.
  - [ ] Reconnected network, tapped **Sync Now**, and verified outbox drained cleanly without overwriting pending local edits.
