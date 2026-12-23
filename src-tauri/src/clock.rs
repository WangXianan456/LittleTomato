//! Local wall-clock helpers.
//!
//! Quiet hours and daily backups both depend on the user's local date and time,
//! not UTC. Windows is the shipping target; the non-Windows branch is a UTC
//! fallback used only for development builds.

#[derive(Clone, Copy, Debug, PartialEq, Eq)]
pub struct LocalTime {
    pub year: u16,
    pub month: u16,
    pub day: u16,
    pub hour: u16,
    pub minute: u16,
    pub second: u16,
    pub millisecond: u16,
}

impl LocalTime {
    pub fn minute_of_day(&self) -> u32 {
        (self.hour as u32 % 24) * 60 + (self.minute as u32 % 60)
    }
    pub fn date(&self) -> String {
        format!("{:04}-{:02}-{:02}", self.year, self.month, self.day)
    }
    /// Sortable, filename-safe local timestamp.
    pub fn stamp(&self) -> String {
        format!(
            "{}-{:02}{:02}{:02}-{:03}",
            self.date(),
            self.hour,
            self.minute,
            self.second,
            self.millisecond
        )
    }
    pub fn iso_local(&self) -> String {
        format!(
            "{}T{:02}:{:02}:{:02}.{:03}",
            self.date(),
            self.hour,
            self.minute,
            self.second,
            self.millisecond
        )
    }
}

#[cfg(windows)]
pub fn local_now() -> LocalTime {
    use windows_sys::Win32::{Foundation::SYSTEMTIME, System::SystemInformation::GetLocalTime};
    let mut time = SYSTEMTIME {
        wYear: 0,
        wMonth: 0,
        wDayOfWeek: 0,
        wDay: 0,
        wHour: 0,
        wMinute: 0,
        wSecond: 0,
        wMilliseconds: 0,
    };
    // GetLocalTime fills the struct; the product targets Windows.
    unsafe { GetLocalTime(&mut time) };
    LocalTime {
        year: time.wYear,
        month: time.wMonth,
        day: time.wDay,
        hour: time.wHour,
        minute: time.wMinute,
        second: time.wSecond,
        millisecond: time.wMilliseconds,
    }
}

#[cfg(not(windows))]
pub fn local_now() -> LocalTime {
    let total = std::time::SystemTime::now()
        .duration_since(std::time::UNIX_EPOCH)
        .unwrap_or_default();
    let seconds = total.as_secs() as i64;
    let millis = total.subsec_millis() as u16;
    let days = seconds.div_euclid(86_400);
    let seconds_of_day = seconds.rem_euclid(86_400) as u32;
    let (year, month, day) = civil_from_days(days);
    LocalTime {
        year,
        month,
        day,
        hour: (seconds_of_day / 3600) as u16,
        minute: ((seconds_of_day % 3600) / 60) as u16,
        second: (seconds_of_day % 60) as u16,
        millisecond: millis,
    }
}

/// Howard Hinnant's `civil_from_days`, for the UTC fallback.
#[cfg(not(windows))]
fn civil_from_days(days: i64) -> (u16, u16, u16) {
    let z = days + 719_468;
    let era = if z >= 0 { z } else { z - 146_096 } / 146_097;
    let doe = z - era * 146_097;
    let yoe = (doe - doe / 1460 + doe / 36_524 - doe / 146_096) / 365;
    let y = yoe + era * 400;
    let doy = doe - (365 * yoe + yoe / 4 - yoe / 100);
    let mp = (5 * doy + 2) / 153;
    let d = doy - (153 * mp + 2) / 5 + 1;
    let m = mp + if mp < 10 { 3 } else { -9 };
    let year = y + if m <= 2 { 1 } else { 0 };
    (year as u16, m as u16, d as u16)
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn local_time_formats_for_quiet_hours_and_backups() {
        let time = LocalTime {
            year: 2026,
            month: 12,
            day: 21,
            hour: 9,
            minute: 5,
            second: 7,
            millisecond: 42,
        };
        assert_eq!(time.minute_of_day(), 9 * 60 + 5);
        assert_eq!(time.date(), "2026-12-21");
        assert_eq!(time.stamp(), "2026-12-21-090507-042");
        assert_eq!(time.iso_local(), "2026-12-21T09:05:07.042");
        assert!(local_now().minute_of_day() < 1440);
    }
}
