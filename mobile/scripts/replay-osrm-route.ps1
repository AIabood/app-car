<#
.SYNOPSIS
    AppCar Development-Only OSRM Route GPS Replay Tool

.DESCRIPTION
    Fetches the exact driving route from the public OSRM routing server (matching
    AppCar's route.service.ts), samples points along the road geometry at 5-15m
    intervals, and streams them to an Android Emulator using 'adb emu geo fix'.
    
    This operates completely outside the React Native runtime so expo-location
    remains the genuine source of truth for coordinates, speed, and heading.

.PARAMETER StartLat
    Origin latitude (defaults to Mecca St / 7th Circle area in Amman: 31.9539)

.PARAMETER StartLng
    Origin longitude (defaults to 35.8576)

.PARAMETER EndLat
    Destination latitude (defaults to Abdali area in Amman: 31.9630)

.PARAMETER EndLng
    Destination longitude (defaults to 35.9100)

.PARAMETER Speed
    Simulation playback speed in km/h (default: 50).
    Used solely by this script to determine delay between GPS fixes.

.PARAMETER StepDistance
    Target distance in meters between consecutive replay points (default: 10).
    Recommended: 5-15 meters.

.PARAMETER Emulator
    Specific Android emulator ID (e.g. 'emulator-5554').
    If omitted and exactly one device is attached, it is detected automatically.

.PARAMETER AdbPath
    Optional explicit path to adb.exe. If omitted, PATH and Android SDK
    locations are checked automatically.

.PARAMETER Loop
    Repeat route continuously until stopped with Ctrl+C.

.PARAMETER DryRun
    Fetch and sample route, displaying points without sending to emulator.

.EXAMPLE
    .\scripts\replay-osrm-route.ps1 -StartLat 31.9539 -StartLng 35.8576 -EndLat 31.9630 -EndLng 35.9100 -Speed 40
#>

[CmdletBinding()]
param(
    [Parameter(Position = 0)]
    [double]$StartLat = 31.9539,

    [Parameter(Position = 1)]
    [double]$StartLng = 35.8576,

    [Parameter(Position = 2)]
    [double]$EndLat = 31.9630,

    [Parameter(Position = 3)]
    [double]$EndLng = 35.9100,

    [Parameter()]
    [ValidateRange(5, 200)]
    [double]$Speed = 50.0,

    [Parameter()]
    [ValidateRange(3, 50)]
    [double]$StepDistance = 10.0,

    [Parameter()]
    [string]$Emulator = "",

    [Parameter()]
    [string]$AdbPath = "",

    [Parameter()]
    [int]$MaxPoints = 0,

    [Parameter()]
    [switch]$Loop,

    [Parameter()]
    [switch]$DryRun
)

$ErrorActionPreference = "Stop"

# Set console output encoding to UTF-8
[Console]::OutputEncoding = [System.Text.Encoding]::UTF8

# Ensure invariant culture for formatting decimals (dots instead of commas)
$invCulture = [System.Globalization.CultureInfo]::InvariantCulture

# ==============================================================================
# Helper Functions: Geodesic Math & Route Sampling
# ==============================================================================

function To-Radians([double]$degrees) {
    return ($degrees * [Math]::PI) / 180.0
}

function To-Degrees([double]$radians) {
    return ($radians * 180.0) / [Math]::PI
}

# Haversine distance in meters
function Get-HaversineDistanceMeters(
    [double]$lat1, [double]$lon1,
    [double]$lat2, [double]$lon2
) {
    $R = 6371000.0 # Earth radius in meters
    $dLat = To-Radians ($lat2 - $lat1)
    $dLon = To-Radians ($lon2 - $lon1)
    $rLat1 = To-Radians $lat1
    $rLat2 = To-Radians $lat2

    $a = [Math]::Sin($dLat / 2.0) * [Math]::Sin($dLat / 2.0) +
         [Math]::Cos($rLat1) * [Math]::Cos($rLat2) *
         [Math]::Sin($dLon / 2.0) * [Math]::Sin($dLon / 2.0)
    $c = 2.0 * [Math]::Atan2([Math]::Sqrt($a), [Math]::Sqrt(1.0 - $a))
    return $R * $c
}

# Bearing / Heading in degrees (0..360)
function Get-Bearing(
    [double]$lat1, [double]$lon1,
    [double]$lat2, [double]$lon2
) {
    $rLat1 = To-Radians $lat1
    $rLat2 = To-Radians $lat2
    $dLon = To-Radians ($lon2 - $lon1)

    $y = [Math]::Sin($dLon) * [Math]::Cos($rLat2)
    $x = [Math]::Cos($rLat1) * [Math]::Sin($rLat2) -
         [Math]::Sin($rLat1) * [Math]::Cos($rLat2) * [Math]::Cos($dLon)
    $bearingRad = [Math]::Atan2($y, $x)
    $bearingDeg = (To-Degrees $bearingRad + 360.0) % 360.0
    return [Math]::Round($bearingDeg, 1)
}

# Sample OSRM geometry points to produce target spacing (5-15m)
function Sample-RouteGeometry([array]$rawCoords, [double]$targetStepMeters) {
    if ($rawCoords.Count -lt 2) {
        return @()
    }

    $sampled = [System.Collections.Generic.List[PSCustomObject]]::new()

    # Raw coords are [lng, lat] pairs from OSRM GeoJSON
    $firstLng = [double]$rawCoords[0][0]
    $firstLat = [double]$rawCoords[0][1]

    $sampled.Add([PSCustomObject]@{
        Latitude  = $firstLat
        Longitude = $firstLng
        DistanceToNext = 0.0
        Bearing   = 0.0
    })

    $lastPoint = $sampled[0]

    for ($i = 0; $i -lt ($rawCoords.Count - 1); $i++) {
        $p1Lng = [double]$rawCoords[$i][0]
        $p1Lat = [double]$rawCoords[$i][1]
        $p2Lng = [double]$rawCoords[$i + 1][0]
        $p2Lat = [double]$rawCoords[$i + 1][1]

        $segmentDist = Get-HaversineDistanceMeters $p1Lat $p1Lng $p2Lat $p2Lng

        if ($segmentDist -le 1.0) {
            # Skip negligible micro-points
            continue
        }

        $segmentBearing = Get-Bearing $p1Lat $p1Lng $p2Lat $p2Lng

        if ($segmentDist -gt ($targetStepMeters * 1.5)) {
            # Subdivide long segment into evenly spaced intermediate points
            $subdivisions = [int][Math]::Ceiling($segmentDist / $targetStepMeters)
            $stepFraction = 1.0 / $subdivisions

            for ($s = 1; $s -le $subdivisions; $s++) {
                $frac = $s * $stepFraction
                $interpLat = $p1Lat + ($p2Lat - $p1Lat) * $frac
                $interpLng = $p1Lng + ($p2Lng - $p1Lng) * $frac

                $distFromLast = Get-HaversineDistanceMeters $lastPoint.Latitude $lastPoint.Longitude $interpLat $interpLng
                if ($distFromLast -ge ($targetStepMeters * 0.6) -or $s -eq $subdivisions) {
                    $pt = [PSCustomObject]@{
                        Latitude  = $interpLat
                        Longitude = $interpLng
                        DistanceToNext = 0.0
                        Bearing   = $segmentBearing
                    }
                    $lastPoint.DistanceToNext = $distFromLast
                    $sampled.Add($pt)
                    $lastPoint = $pt
                }
            }
        } else {
            # Keep raw vertex to faithfully preserve road turns
            $distFromLast = Get-HaversineDistanceMeters $lastPoint.Latitude $lastPoint.Longitude $p2Lat $p2Lng
            if ($distFromLast -ge ($targetStepMeters * 0.5) -or $i -eq ($rawCoords.Count - 2)) {
                $pt = [PSCustomObject]@{
                    Latitude  = $p2Lat
                    Longitude = $p2Lng
                    DistanceToNext = 0.0
                    Bearing   = $segmentBearing
                }
                $lastPoint.DistanceToNext = $distFromLast
                $sampled.Add($pt)
                $lastPoint = $pt
            }
        }
    }

    # Ensure last point heading is updated from previous
    if ($sampled.Count -ge 2) {
        $sampled[$sampled.Count - 1].Bearing = $sampled[$sampled.Count - 2].Bearing
    }

    return $sampled
}

# ==============================================================================
# ADB Resolution & Device Detection
# ==============================================================================

function Resolve-AdbExecutable([string]$providedPath) {
    if ($providedPath -and (Test-Path $providedPath)) {
        return (Resolve-Path $providedPath).Path
    }

    # Check PATH
    $cmd = Get-Command "adb" -ErrorAction SilentlyContinue
    if ($cmd) {
        return $cmd.Source
    }

    # Common Android SDK paths on Windows
    $candidatePaths = @(
        "$env:LOCALAPPDATA\Android\Sdk\platform-tools\adb.exe",
        "$env:ANDROID_HOME\platform-tools\adb.exe",
        "$env:ANDROID_SDK_ROOT\platform-tools\adb.exe",
        "C:\Android\sdk\platform-tools\adb.exe"
    )

    foreach ($path in $candidatePaths) {
        if ($path -and (Test-Path $path)) {
            return $path
        }
    }

    throw "ADB executable not found. Please add adb to your PATH, set ANDROID_HOME, or use the -AdbPath parameter."
}

function Get-ConnectedEmulators([string]$adb) {
    $rawOutput = & $adb devices
    $devices = [System.Collections.Generic.List[string]]::new()

    foreach ($line in $rawOutput) {
        $trimmed = $line.Trim()
        if ($trimmed -match "^([a-zA-Z0-9_\-]+)\s+device$") {
            $devices.Add($Matches[1])
        }
    }

    return ,$devices.ToArray()
}

# ==============================================================================
# Main Execution
# ==============================================================================

Write-Host ""
Write-Host "==========================================================" -ForegroundColor Cyan
Write-Host "      AppCar OSRM Route GPS Replay Utility (Dev Only)    " -ForegroundColor Cyan
Write-Host "==========================================================" -ForegroundColor Cyan
Write-Host ""

# 1. Resolve ADB
$resolvedAdb = $null
if (-not $DryRun) {
    try {
        $resolvedAdb = Resolve-AdbExecutable $AdbPath
        Write-Host "[ADB] Found binary: $resolvedAdb" -ForegroundColor DarkGray
    } catch {
        Write-Error $_.Exception.Message
        exit 1
    }

    # 2. Detect target emulator
    $connected = @(Get-ConnectedEmulators $resolvedAdb)
    if ($connected.Count -eq 0) {
        Write-Error "No active Android emulators or devices found via '$resolvedAdb devices'. Start an emulator in Android Studio and retry."
        exit 1
    }

    if ([string]::IsNullOrWhiteSpace($Emulator)) {
        if ($connected.Count -eq 1) {
            $Emulator = $connected[0]
            Write-Host "[ADB] Auto-selected active device: $Emulator" -ForegroundColor Green
        } else {
            Write-Host "Multiple Android devices detected:" -ForegroundColor Yellow
            foreach ($dev in $connected) {
                Write-Host "  - $dev" -ForegroundColor Yellow
            }
            Write-Error "Please specify which device to target using -Emulator <id> (e.g. -Emulator $($connected[0]))"
            exit 1
        }
    } else {
        if (-not ($connected -contains $Emulator)) {
            Write-Warning "Device '$Emulator' was not found in active devices list ($($connected -join ', ')). Will attempt anyway."
        } else {
            Write-Host "[ADB] Target device: $Emulator" -ForegroundColor Green
        }
    }
} else {
    Write-Host "[DRY-RUN] ADB execution disabled. Previewing route calculations." -ForegroundColor Magenta
}

# 3. Request route from OSRM public API (same endpoint used by mobile/src/services/route.service.ts)
$osrmStartStr = [string]::Format($invCulture, "{0:F6},{1:F6}", $StartLng, $StartLat)
$osrmEndStr   = [string]::Format($invCulture, "{0:F6},{1:F6}", $EndLng, $EndLat)
$osrmUrl = "https://router.project-osrm.org/route/v1/driving/$osrmStartStr;$osrmEndStr`?overview=full&geometries=geojson&steps=true"

Write-Host "[OSRM] Requesting route from ($StartLat, $StartLng) -> ($EndLat, $EndLng)..." -ForegroundColor Cyan

try {
    $response = Invoke-RestMethod -Uri $osrmUrl -Method Get -TimeoutSec 15
} catch {
    Write-Error "[OSRM] Network request failed: $($_.Exception.Message)"
    exit 1
}

if ($response.code -ne "Ok" -or -not $response.routes -or $response.routes.Count -eq 0) {
    Write-Error "[OSRM] No route returned (Code: $($response.code)). Verify your coordinates."
    exit 1
}

$route = $response.routes[0]
$rawDistanceMeters = [double]$route.distance
$rawDurationSeconds = [double]$route.duration
$rawPoints = $route.geometry.coordinates

Write-Host "[OSRM] Route received successfully!" -ForegroundColor Green
Write-Host "       Distance : $([Math]::Round($rawDistanceMeters / 1000.0, 2)) km"
Write-Host "       Duration : $([Math]::Round($rawDurationSeconds / 60.0, 1)) min"
Write-Host "       Raw Nodes: $($rawPoints.Count) coordinates"
Write-Host ""

# 4. Sample route geometry
Write-Host "[REPLAY] Sampling route (target spacing: ~$StepDistance m)..." -ForegroundColor Cyan
$sampledRoute = Sample-RouteGeometry $rawPoints $StepDistance
Write-Host "[REPLAY] Prepared $($sampledRoute.Count) playback points." -ForegroundColor Green
Write-Host "         Configured replay speed: $Speed km/h (~$([Math]::Round($Speed / 3.6, 1)) m/s)"
Write-Host ""

if ($sampledRoute.Count -eq 0) {
    Write-Error "[REPLAY] Could not sample points from route geometry."
    exit 1
}

# 5. Playback Loop
$speedMps = $Speed * (1000.0 / 3600.0)
$totalReplayPoints = $sampledRoute.Count
if ($MaxPoints -gt 0 -and $MaxPoints -lt $totalReplayPoints) {
    $totalReplayPoints = $MaxPoints
    Write-Host "[REPLAY] Capped at first $totalReplayPoints points (-MaxPoints)." -ForegroundColor Yellow
}
$roundNumber = 1

Write-Host "==========================================================" -ForegroundColor DarkGray
Write-Host "  Starting GPS Replay | Press CTRL+C at any time to stop  " -ForegroundColor Yellow
Write-Host "==========================================================" -ForegroundColor DarkGray
Write-Host ""

try {
    do {
        if ($Loop -and $roundNumber -gt 1) {
            Write-Host "`n[LOOP] Starting pass #$roundNumber...`n" -ForegroundColor Magenta
        }

        for ($idx = 0; $idx -lt $totalReplayPoints; $idx++) {
            $pt = $sampledRoute[$idx]
            $pointNumber = $idx + 1

            $latStr = [string]::Format($invCulture, "{0:F6}", $pt.Latitude)
            $lngStr = [string]::Format($invCulture, "{0:F6}", $pt.Longitude)
            $bearingStr = [string]::Format($invCulture, "{0:000.0}", $pt.Bearing)
            $pct = [Math]::Round(($pointNumber / $totalReplayPoints) * 100.0, 1)

            # Send ADB emu geo fix
            # Note: adb emu geo fix takes: <longitude> <latitude> [altitude]
            if (-not $DryRun) {
                $fixOutput = & $resolvedAdb -s $Emulator emu geo fix $lngStr $latStr
            }

            # Console status line
            $statusText = "[GPS] ($pointNumber/$totalReplayPoints - $pct%) Lat: $latStr | Lng: $lngStr | Bearing: ${bearingStr} deg"
            Write-Host $statusText -ForegroundColor Cyan

            # Calculate delay to next point based on distance and test speed
            if ($idx -lt ($totalReplayPoints - 1)) {
                if ($DryRun) {
                    Start-Sleep -Milliseconds 20
                } else {
                    $distToNext = $pt.DistanceToNext
                    if ($distToNext -le 0.0) {
                        $distToNext = $StepDistance
                    }
                    $delaySeconds = $distToNext / $speedMps
                    $delayMs = [int][Math]::Max(100, [Math]::Round($delaySeconds * 1000.0))

                    Start-Sleep -Milliseconds $delayMs
                }
            }
        }

        $roundNumber++
    } while ($Loop)

    Write-Host ""
    Write-Host "[REPLAY] Completed all $totalReplayPoints points. Destination reached!" -ForegroundColor Green
    Write-Host ""
}
catch [System.Management.Automation.PipelineStoppedException] {
    Write-Host "`n[REPLAY] Playback paused/cancelled by user (Ctrl+C). Exiting safely.`n" -ForegroundColor Yellow
}
catch {
    Write-Host "`n[REPLAY] Playback stopped: $($_.Exception.Message)`n" -ForegroundColor Red
}
