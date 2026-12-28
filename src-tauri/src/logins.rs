//! The sign-ins made in the built-in browser. The user signs in on the site's
//! own page; yt2mp never sees a password, only the cookies the page was given,
//! and hands them to that same site and no other.

use crate::platform::Platform;
use serde::Serialize;
use std::collections::BTreeSet;
use std::sync::Mutex;
use tauri::AppHandle;

/// A site, a page of it, and the cookie that exists only while signed in.
const SITES: [(Platform, &str, &str); 5] = [
    (Platform::Instagram, "https://www.instagram.com/", "sessionid"),
    (Platform::TikTok, "https://www.tiktok.com/", "sessionid"),
    (Platform::YouTube, "https://www.youtube.com/", "LOGIN_INFO"),
    (Platform::Twitter, "https://x.com/", "auth_token"),
    (Platform::Twitch, "https://www.twitch.tv/", "auth-token"),
];

/// Cookie file lines of each signed-in site, as last read from the browser.
/// In memory only.
static JARS: Mutex<Vec<(Platform, String)>> = Mutex::new(Vec::new());

/// Links a site refused until it was asked with the login.
static GATED: Mutex<BTreeSet<String>> = Mutex::new(BTreeSet::new());

fn holds(lines: &str, name: &str) -> bool {
    lines.lines().any(|l| {
        let mut f = l.split('\t').skip(5);
        f.next() == Some(name) && f.next().is_some_and(|v| !v.is_empty())
    })
}

/// Reads one site's sign-in again; true while there is one.
pub async fn refresh(app: &AppHandle, site: Platform) -> bool {
    let Some((_, home, name)) = SITES.iter().find(|(p, ..)| *p == site) else { return false };
    let lines = crate::tabs::page_access(app, home, home).await.cookies;
    let signed_in = holds(&lines, name);
    let mut jars = JARS.lock().unwrap();
    jars.retain(|(p, _)| *p != site);
    if signed_in {
        jars.push((site, lines));
    }
    signed_in
}

/// The cookie file lines to send to `site`, if the user is signed in there.
pub fn jar(site: Platform) -> Option<String> {
    JARS.lock().unwrap().iter().find(|(p, _)| *p == site).map(|(_, l)| l.clone())
}

/// The same as one `Cookie:` header.
pub fn header(site: Platform) -> Option<String> {
    Some(
        jar(site)?
            .lines()
            .filter_map(|l| {
                let mut f = l.split('\t').skip(5);
                Some(format!("{}={}", f.next()?, f.next()?))
            })
            .collect::<Vec<_>>()
            .join("; "),
    )
}

/// YouTube, X and Twitch show most things to anyone, so they get the login
/// only for a link they refused without it.
pub fn gate(url: &str) {
    GATED.lock().unwrap().insert(url.to_string());
}

pub fn is_gated(url: &str) -> bool {
    GATED.lock().unwrap().contains(url)
}

#[derive(Serialize)]
#[serde(rename_all = "camelCase")]
pub struct Login {
    site: Platform,
    signed_in: bool,
}

/// Every site yt2mp can use a sign-in for, and whether there is one.
#[tauri::command]
pub async fn site_logins(app: AppHandle) -> Vec<Login> {
    let mut out = Vec::new();
    for (site, ..) in SITES {
        out.push(Login { site, signed_in: refresh(&app, site).await });
    }
    out
}

/// Signs out of one site by dropping its cookies from the built-in browser.
#[tauri::command]
pub async fn site_logout(app: AppHandle, site: Platform) -> Result<(), String> {
    let (_, home, _) = SITES.iter().find(|(p, ..)| *p == site).ok_or("Unknown site.")?;
    crate::tabs::forget_cookies(&app, home).await?;
    JARS.lock().unwrap().retain(|(p, _)| *p != site);
    Ok(())
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn only_a_filled_session_cookie_counts() {
        let line = |name: &str, value: &str| format!(".x.com\tTRUE\t/\tTRUE\t0\t{name}\t{value}\n");
        assert!(holds(&(line("guest", "1") + &line("auth_token", "abc")), "auth_token"));
        assert!(!holds(&line("auth_token", ""), "auth_token"));
        assert!(!holds(&line("not_auth_token", "abc"), "auth_token"));
        JARS.lock().unwrap().push((Platform::Twitch, line("a", "1") + &line("b", "2")));
        assert_eq!(header(Platform::Twitch).as_deref(), Some("a=1; b=2"));
    }
}
