//! TikTok photo posts. yt-dlp turns their address away ("Unsupported URL"),
//! and under the video address it only finds the music. That second page lists
//! the pictures as well, and needs no login for a public post.

use crate::instagram::{Item, Post, Sound};
use crate::platform::{Platform, GONE};
use serde_json::Value;

const HOME: &str = "https://www.tiktok.com/";
const AGENT: &str = "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/140.0.0.0 Safari/537.36";
const UNREAD: &str = "Couldn't reach TikTok. Try again.";

fn client() -> Result<reqwest::Client, String> {
    reqwest::Client::builder()
        .timeout(std::time::Duration::from_secs(15))
        .user_agent(AGENT)
        .build()
        .map_err(|_| UNREAD.to_string())
}

/// The number of a photo post, when the link is one. A short link doesn't say
/// what it is, so it is followed to the address it stands for.
pub async fn photo_id(url: &str) -> Option<String> {
    if !is_short(url) {
        return id_in(url);
    }
    id_in(client().ok()?.get(url.trim()).send().await.ok()?.url().as_str())
}

/// vm.tiktok.com/…, vt.tiktok.com/… and tiktok.com/t/…
fn is_short(url: &str) -> bool {
    let rest = url.trim().split_once("://").map_or("", |(_, rest)| rest);
    ["vm.tiktok.com/", "vt.tiktok.com/", "www.tiktok.com/t/", "tiktok.com/t/"].iter().any(|s| rest.starts_with(s))
}

fn id_in(url: &str) -> Option<String> {
    let (before, after) = url.split_once("/photo/")?;
    let id: String = after.chars().take_while(char::is_ascii_digit).collect();
    (before.contains("tiktok.com/@") && !id.is_empty()).then_some(id)
}

pub async fn photos(id: &str, cookie: Option<String>) -> Result<Post, String> {
    let client = client()?;
    // Now and then the page comes without its data; the next one has it.
    for _ in 0..3 {
        let mut ask = client.get(format!("{HOME}@_/video/{id}"));
        if let Some(cookie) = &cookie {
            ask = ask.header("Cookie", cookie);
        }
        let Ok(answer) = ask.send().await else { continue };
        let Ok(page) = answer.text().await else { continue };
        if let Some(detail) = detail(&page) {
            return from_detail(&detail).ok_or_else(|| GONE.to_string());
        }
    }
    Err(UNREAD.into())
}

fn detail(page: &str) -> Option<Value> {
    let rest = &page[page.find("id=\"__UNIVERSAL_DATA_FOR_REHYDRATION__\"")?..];
    let json = rest.split_once('>')?.1.split_once("</script>")?.0;
    let mut all: Value = serde_json::from_str(json).ok()?;
    all.pointer_mut("/__DEFAULT_SCOPE__/webapp.video-detail").map(Value::take)
}

fn from_detail(detail: &Value) -> Option<Post> {
    let post = detail.pointer("/itemInfo/itemStruct")?;
    let text = |path: &str| post.pointer(path).and_then(Value::as_str).unwrap_or("").to_string();
    let items: Vec<Item> = post.pointer("/imagePost/images")?.as_array()?.iter().filter_map(picture).collect();
    if items.is_empty() {
        return None;
    }
    let (id, owner) = (text("/id"), text("/author/uniqueId"));
    Some(Post {
        site: Platform::TikTok,
        url: format!("{HOME}@{owner}/photo/{id}"),
        sound: (!text("/music/playUrl").is_empty()).then(|| Sound {
            url: format!("{HOME}@{owner}/video/{id}"),
            duration: post.pointer("/music/duration").and_then(Value::as_f64).unwrap_or(0.0),
        }),
        avatar: text("/author/avatarThumb"),
        caption: text("/desc"),
        story: false,
        id,
        owner,
        items,
    })
}

fn picture(p: &Value) -> Option<Item> {
    let url = p.pointer("/imageURL/urlList/0")?.as_str()?.to_string();
    let side = |key: &str| p.get(key).and_then(Value::as_u64).unwrap_or(0);
    Some(Item {
        video: false,
        thumb: url.clone(),
        url,
        width: side("imageWidth"),
        height: side("imageHeight"),
        duration: 0.0,
        taken: 0,
    })
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn a_photo_post_is_known_by_its_address() {
        assert_eq!(id_in("https://www.tiktok.com/@a.b/photo/771?_r=1").as_deref(), Some("771"));
        assert_eq!(id_in("https://www.tiktok.com/@a/video/771"), None);
        assert_eq!(id_in("https://x.com/a/status/1/photo/1"), None);
        assert!(is_short("https://vt.tiktok.com/ZS1/") && is_short("https://www.tiktok.com/t/ZS1/"));
        assert!(!is_short("https://www.tiktok.com/@a/video/771"));
    }

    #[test]
    fn the_page_gives_the_pictures_and_the_sound() {
        let data = serde_json::json!({"__DEFAULT_SCOPE__": {"webapp.video-detail": {"itemInfo": {"itemStruct": {
            "id": "771", "desc": "Two", "author": {"uniqueId": "a", "avatarThumb": "av"},
            "music": {"playUrl": "m", "duration": 16},
            "imagePost": {"images": [
                {"imageURL": {"urlList": ["one", "copy"]}, "imageWidth": 736, "imageHeight": 491},
                {"imageURL": {"urlList": []}},
                {"imageURL": {"urlList": ["two"]}}
            ]}}}}}});
        let page = format!("<script id=\"__UNIVERSAL_DATA_FOR_REHYDRATION__\" type=\"application/json\">{data}</script>");
        let post = from_detail(&detail(&page).unwrap()).unwrap();
        assert_eq!(post.items.iter().map(|i| i.url.as_str()).collect::<Vec<_>>(), ["one", "two"]);
        assert_eq!(post.url, "https://www.tiktok.com/@a/photo/771");
        assert_eq!(post.sound.unwrap().url, "https://www.tiktok.com/@a/video/771");
        assert!(detail("<html>wait</html>").is_none());
        assert!(from_detail(&serde_json::json!({"statusCode": 10204})).is_none());
    }
}
