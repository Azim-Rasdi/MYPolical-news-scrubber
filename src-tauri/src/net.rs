use reqwest::header::{ACCEPT, USER_AGENT};
use reqwest::{redirect, Client, Url};
use serde::Serialize;
use std::time::Duration;

const MAX_BYTES: usize = 3_000_000;

#[derive(Debug, Serialize)]
pub struct Page {
    status: u16,
    /// Where the page was found, after any redirects.
    url: String,
    data: String,
}

/// News links come from other sites, so they may not point at this computer or its network.
fn is_public_site(url: &Url) -> bool {
    if !matches!(url.scheme(), "http" | "https") {
        return false;
    }
    let Some(host) = url.domain() else {
        return false; // An IP address: no news site is linked that way.
    };
    let host = host.trim_end_matches('.').to_ascii_lowercase();
    host.contains('.')
        && ![".localhost", ".local", ".internal", ".lan", ".home.arpa"]
            .iter()
            .any(|suffix| host.ends_with(suffix))
}

pub fn client() -> reqwest::Result<Client> {
    Client::builder()
        .connect_timeout(Duration::from_secs(10))
        .timeout(Duration::from_secs(20))
        .redirect(redirect::Policy::custom(|attempt| {
            if attempt.previous().len() > 5 {
                attempt.error("too many redirects")
            } else if is_public_site(attempt.url()) {
                attempt.follow()
            } else {
                attempt.error("redirected to a private address")
            }
        }))
        .build()
}

pub async fn get(client: &Client, url: &str, accept: &str, user_agent: &str) -> Result<Page, String> {
    let url = Url::parse(url).map_err(|e| e.to_string())?;
    if !is_public_site(&url) {
        return Err("Only public websites can be loaded.".to_string());
    }
    let mut res = client
        .get(url)
        .header(ACCEPT, accept)
        .header(USER_AGENT, user_agent)
        .send()
        .await
        .map_err(|e| e.to_string())?;
    let status = res.status().as_u16();
    let url = res.url().to_string();
    let mut body = Vec::new();
    while let Some(chunk) = res.chunk().await.map_err(|e| e.to_string())? {
        body.extend_from_slice(&chunk);
        if body.len() >= MAX_BYTES {
            body.truncate(MAX_BYTES);
            break;
        }
    }
    Ok(Page {
        status,
        url,
        data: String::from_utf8_lossy(&body).into_owned(),
    })
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn only_public_sites_are_allowed() {
        let ok = |u: &str| is_public_site(&Url::parse(u).unwrap());
        assert!(ok("https://www.malaymail.com/feed"));
        for bad in [
            "http://localhost/",
            "http://127.0.0.1:9222/",
            "http://2130706433/",
            "http://[::1]/",
            "http://192.168.0.1/",
            "http://router/",
            "http://nas.local/",
            "http://tauri.localhost./",
            "file:///C:/secret.txt",
        ] {
            assert!(!ok(bad), "{bad}");
        }
    }
}
