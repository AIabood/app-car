# AppCar Route GPS Replay Utility

A development-only testing tool that simulates realistic vehicle movement along the exact road route calculated by OSRM, streaming GPS coordinates into the Android Emulator via ADB (`adb emu geo fix`).

---

## Why External ADB Replay (vs. In-App Simulation)?

In production, AppCar relies on `expo-location` as the single source of truth for:
* GPS Coordinates (`latitude`, `longitude`)
* GPS Movement Filter (> 5m threshold)
* Vehicle Speed (`location.coords.speed`)
* Vehicle Bearing / Heading (`location.coords.heading`)
* Off-route detection and re-routing
* Turn-by-turn instruction advancement
* Arrival detection

Adding `setInterval`, mock timers, or fake coordinate interpolation inside `NavigationContext.tsx` pollutes production code, circumvents device GPS filters, and masks real-world navigation bugs.

By replaying coordinates via **ADB emulator geo fixes**:
1. The Android OS receives external GPS updates through its mock/hardware GPS provider.
2. `expo-location` catches genuine location events with real accuracy and timestamp metadata.
3. AppCar's navigation intelligence processes updates exactly as it would on a physical phone mounted in a moving car.
4. Production navigation code remains 100% clean and unmodified.

---

## Prerequisites

1. **Android Studio & Android Emulator**:
   - An AVD (Android Virtual Device) running with Google Play or Google APIs.
2. **Android SDK Platform-Tools (`adb`)**:
   - Typically located at `%LOCALAPPDATA%\Android\Sdk\platform-tools\adb.exe`.
   - The script automatically checks common Android SDK paths even if `adb` is not registered in your Windows system `PATH`.
3. **PowerShell**:
   - Windows PowerShell 5.1 or PowerShell Core (pwsh 7+).

---

## Verifying ADB & Emulator ID

To verify your Android device connection manually:

```powershell
adb devices
```

Output:
```text
List of devices attached
emulator-5554    device
```

If multiple devices are listed (e.g. `emulator-5554`, `emulator-5556`), note the emulator ID you want to target.

---

## Running the Replay Script

Open PowerShell in `c:\Users\abood\app-car\mobile` and run:

### 1. Default Route (Amman Mecca St -> Abdali at 50 km/h)
```powershell
.\scripts\replay-osrm-route.ps1
```

### 2. Custom Coordinates & Speed
```powershell
.\scripts\replay-osrm-route.ps1 `
  -StartLat 31.9539 `
  -StartLng 35.8576 `
  -EndLat 31.9630 `
  -EndLng 35.9100 `
  -Speed 40
```

### 3. Targeting a Specific Emulator
```powershell
.\scripts\replay-osrm-route.ps1 `
  -Emulator emulator-5554 `
  -Speed 60
```

### 4. Continuous Loop Mode
Keeps repeating the route until you press `Ctrl+C`:
```powershell
.\scripts\replay-osrm-route.ps1 -Loop
```

### 5. Dry-Run / Preview (Without Sending ADB Commands)
```powershell
.\scripts\replay-osrm-route.ps1 -DryRun
```

---

## Parameters Reference

| Parameter | Type | Default | Description |
| :--- | :--- | :--- | :--- |
| `-StartLat` | `double` | `31.9539` | Origin latitude |
| `-StartLng` | `double` | `35.8576` | Origin longitude |
| `-EndLat` | `double` | `31.9630` | Destination latitude |
| `-EndLng` | `double` | `35.9100` | Destination longitude |
| `-Speed` | `double` | `50` | Test speed in km/h. Governs time delays between GPS fixes. |
| `-StepDistance` | `double` | `10` | Spacing in meters between replay points (target: 5-15m). |
| `-Emulator` | `string` | Auto-detect | Target device ID (e.g. `emulator-5554`). |
| `-AdbPath` | `string` | Auto-detect | Path to `adb.exe` if installed in a non-standard directory. |
| `-Loop` | `switch` | `false` | Loops route continuously until interrupted. |
| `-DryRun` | `switch` | `false` | Fetches and samples the route without sending ADB fixes. |

---

## How Movement Timing & Speed Work

- **Timing**:
  The script calculates the Haversine distance $d$ (in meters) between consecutive sampled route points. Given the test speed $S$ in km/h:
  $$\text{speed (m/s)} = S \times \frac{1000}{3600}$$
  $$\text{delay (seconds)} = \frac{d}{\text{speed (m/s)}}$$
  The script sleeps for that duration before sending the next fix.
- **Speed Source in AppCar**:
  The `-Speed` parameter is **strictly an external clock rate** for the script. AppCar does not receive or trust this value directly; AppCar continues to inspect `location.coords.speed` provided by `expo-location`.

---

## Route Sampling & Off-Route Prevention

OSRM routes return polyline coordinates representing road geometry. Highways may have coordinates hundreds of meters apart, while sharp turns have dense coordinates.

The script samples points at **5–15 meter intervals**:
- Interpolates straight road stretches so the emulator fires location fixes continuously.
- Ensures distance between consecutive points exceeds AppCar's 5-meter noise filter (`distanceFromLast > 5`).
- Strictly follows the OSRM road geometry line segments, keeping distance-to-route $\approx 0\text{ m}$, preventing false `[OFF-ROUTE]` triggers.

---

## Emulator GPS Characteristics & Limitations

1. **`adb emu geo fix <lon> <lat>`**:
   - Only transmits longitude, latitude, and optional altitude.
   - It does not accept direct speed or heading parameters.
2. **Speed (`location.coords.speed`)**:
   - Depending on the Android Emulator API level and Google Play services version, the emulator OS may compute speed from the delta of consecutive fixes, or it may return `0` / `null`.
   - AppCar's `NavigationContext.tsx` handles this gracefully: when `location.coords.speed` is null or zero, it uses the fallback driving estimate or previous valid speed.
3. **Heading (`location.coords.heading`)**:
   - When moving between points, the emulator location provider may supply a calculated heading. AppCar's `smoothHeading` function filters and applies this heading when moving.
4. **Accuracy (`location.coords.accuracy`)**:
   - The emulator typically reports high accuracy (often 0–5m), which easily passes AppCar's 30-meter noise threshold.

---

## How to Stop Playback

Press `Ctrl+C` at any time in the PowerShell terminal. The script intercepts the interruption signal and exits cleanly without leaving dangling background processes.
