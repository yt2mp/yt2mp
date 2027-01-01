//! Instagram posts yt-dlp can't show: photos, posts with several pictures and
//! videos, and stories. A public post is read from the page Instagram gives
//! other sites to embed, which needs no login. A story, or a post that page
//! won't show, is asked for with the login of the built-in browser.

use crate::platform::Platform;
use serde::Serialize;
use serde_json::Value;

const HOME: &str = "https://www.instagram.com/";
/// Desktop Chrome: the embed page leaves its data out for anything else.
const AGENT: &str = "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/140.0.0.0 Safari/537.36";
/// What instagram.com itself sends along with every request.
const APP_ID: &str = "936619743392459";

#[derive(Serialize, Clone, Debug, PartialEq)]
#[serde(rename_all = "camelCase")]
pub struct Item {
    pub video: bool,
    /// The file itself.
    pub url: String,
    pub thumb: String,
    pub width: u64,
    pub height: u64,
    pub duration: f64,
    /// When a story was put up, in seconds since 1970. Zero for a post.
    pub taken: u64,
}

/// The music under a TikTok photo post.
#[derive(Serialize, Clone, Debug)]
pub struct Sound {
    pub url: String,
    pub duration: f64,
}

#[derive(Serialize, Clone, Debug)]
#[serde(rename_all = "camelCase")]
pub struct Post {
    pub site: Platform,
    pub id: String,
    pub url: String,
    pub owner: String,
    pub avatar: String,
    pub caption: String,
    pub story: bool,
    pub items: Vec<Item>,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub sound: Option<Sound>,
}

impl Post {
    /// The caption's first line, or whose post it is.
    pub fn title(&self) -> String {
        let line = self.caption.lines().map(str::trim).find(|l| !l.is_empty()).unwrap_or("");
        match line.chars().count() {
            0 => format!("{} on {}", self.owner, self.site.label()),
            1..=80 => line.to_string(),
            _ => line.chars().take(80).collect::<String>().trim_end().to_string(),
        }
    }

    /// One video on its own: yt-dlp knows more qualities of it.
    pub fn is_single_video(&self) -> bool {
        !self.story && self.items.len() == 1 && self.items[0].video
    }
}

#[derive(Debug, PartialEq)]
pub enum Link {
    Post(String),
    /// Whose story, and which one when the link names it.
    Story(String, Option<String>),
    Highlight(String),
}

pub fn parse(url: &str) -> Option<Link> {
    let path = url.trim().split_once("://")?.1.split(['?', '#']).next()?;
    let segs: Vec<&str> = path.split('/').skip(1).filter(|s| !s.is_empty()).collect();
    let plain = |s: &str| {
        (!s.is_empty() && s.chars().all(|c| c.is_ascii_alphanumeric() || "-_.".contains(c)))
            .then(|| s.to_string())
    };
    if segs.first() == Some(&"stories") {
        let who = plain(segs.get(1)?)?;
        let which = segs.get(2).and_then(|s| plain(s)).filter(|s| s.chars().all(|c| c.is_ascii_digit()));
        return if who == "highlights" { which.map(Link::Highlight) } else { Some(Link::Story(who, which)) };
    }
    // Also /<name>/p/<code>/, which the site has used since 2024.
    let at = segs.iter().position(|s| matches!(*s, "p" | "reel" | "reels" | "tv")).filter(|i| *i < 2)?;
    plain(segs.get(at + 1)?).map(Link::Post)
}

fn client() -> Result<reqwest::Client, String> {
    reqwest::Client::builder()
        .timeout(std::time::Duration::from_secs(15))
        .user_agent(AGENT)
        .build()
        .map_err(|_| "Couldn't reach Instagram. Try again.".to_string())
}

fn text(v: &Value, path: &str) -> String {
    v.pointer(path).and_then(Value::as_str).unwrap_or("").to_string()
}

fn number(v: &Value, path: &str) -> u64 {
    v.pointer(path).and_then(Value::as_f64).unwrap_or(0.0) as u64
}

/// The public way. `None` when Instagram didn't put the post in the page.
pub async fn public(code: &str) -> Option<Post> {
    let client = client().ok()?;
    // Instagram now and then leaves a first connection hanging; the next one
    // answers in under a second.
    for _ in 0..2 {
        let answer = client
            .get(format!("{HOME}p/{code}/embed/captioned/"))
            .header("Sec-Fetch-Mode", "navigate")
            .timeout(std::time::Duration::from_secs(6))
            .send()
            .await;
        if let Ok(answer) = answer {
            if let Ok(page) = answer.text().await {
                return from_embed(&page, code);
            }
        }
    }
    None
}

/// The page carries the post as JSON written inside a JSON string.
fn from_embed(page: &str, code: &str) -> Option<Post> {
    const MARK: &str = "\"contextJSON\":";
    let rest = &page[page.find(MARK)? + MARK.len()..];
    let inner: String = serde_json::Deserializer::from_str(rest).into_iter().next()?.ok()?;
    let data: Value = serde_json::from_str(&inner).ok()?;
    let media = ["/gql_data/shortcode_media", "/gql_data/xdt_shortcode_media"]
        .iter()
        .find_map(|p| data.pointer(p).filter(|m| m.is_object()))?;

    let nodes: Vec<&Value> = match media.pointer("/edge_sidecar_to_children/edges").and_then(Value::as_array) {
        Some(edges) if !edges.is_empty() => edges.iter().filter_map(|e| e.get("node")).collect(),
        _ => vec![media],
    };
    let items: Vec<Item> = nodes.into_iter().filter_map(embed_item).collect();
    (!items.is_empty()).then(|| Post {
        site: Platform::Instagram,
        sound: None,
        id: code.to_string(),
        url: format!("{HOME}p/{code}/"),
        owner: text(media, "/owner/username"),
        avatar: text(media, "/owner/profile_pic_url"),
        caption: text(media, "/edge_media_to_caption/edges/0/node/text"),
        story: false,
        items,
    })
}

fn embed_item(n: &Value) -> Option<Item> {
    let video = n.get("is_video").and_then(Value::as_bool).unwrap_or(false);
    let largest = n
        .get("display_resources")
        .and_then(Value::as_array)
        .and_then(|all| all.iter().max_by_key(|r| number(r, "/config_width")));
    let picture = largest.map(|r| text(r, "/src")).filter(|s| !s.is_empty()).unwrap_or_else(|| text(n, "/display_url"));
    let url = if video { text(n, "/video_url") } else { picture.clone() };
    (!url.is_empty()).then(|| Item {
        video,
        url,
        thumb: picture,
        width: number(n, "/dimensions/width"),
        height: number(n, "/dimensions/height"),
        duration: n.get("video_duration").and_then(Value::as_f64).unwrap_or(0.0),
        taken: 0,
    })
}

/// One request the way instagram.com makes it, with the user's own login.
async fn ask(path: &str, cookie: &str) -> Result<Value, String> {
    let res = client()?
        .get(format!("{HOME}api/v1/{path}"))
        .header("X-IG-App-ID", APP_ID)
        .header("Cookie", cookie)
        .header("Referer", HOME)
        .send()
        .await
        .map_err(|_| "Couldn't reach the internet. Check your connection and try again.".to_string())?;
    let wants_login = matches!(res.status().as_u16(), 401 | 403) || res.url().path().starts_with("/accounts/login");
    if wants_login {
        return Err(crate::platform::needs_login(Platform::Instagram));
    }
    if res.status().as_u16() == 404 {
        return Err(crate::platform::GONE.into());
    }
    res.json().await.map_err(|_| crate::platform::INSTAGRAM_BLOCKED.to_string())
}

/// The same post through the login, for one the public page doesn't show.
pub async fn signed(code: &str, cookie: &str) -> Result<Post, String> {
    let id = media_id(code).ok_or(crate::platform::GONE)?;
    let data = ask(&format!("media/{id}/info/"), cookie).await?;
    let media = data.pointer("/items/0").ok_or(crate::platform::GONE)?;
    let items: Vec<Item> = match media.get("carousel_media").and_then(Value::as_array) {
        Some(all) => all.iter().filter_map(|m| api_item(m, false)).collect(),
        None => api_item(media, false).into_iter().collect(),
    };
    if items.is_empty() {
        return Err(crate::platform::GONE.into());
    }
    Ok(Post {
        site: Platform::Instagram,
        sound: None,
        id: code.to_string(),
        url: format!("{HOME}p/{code}/"),
        owner: text(media, "/user/username"),
        avatar: text(media, "/user/profile_pic_url"),
        caption: text(media, "/caption/text"),
        story: false,
        items,
    })
}

pub async fn story(link: &Link, cookie: &str) -> Result<Post, String> {
    let (reel, only, url) = match link {
        Link::Story(who, which) => {
            let found = ask(&format!("users/web_profile_info/?username={who}"), cookie).await?;
            let id = text(&found, "/data/user/id");
            if id.is_empty() {
                return Err(crate::platform::GONE.into());
            }
            (id, which.clone(), format!("{HOME}stories/{who}/"))
        }
        Link::Highlight(id) => (format!("highlight:{id}"), None, format!("{HOME}stories/highlights/{id}/")),
        Link::Post(_) => return Err(crate::platform::GONE.into()),
    };
    let data = ask(&format!("feed/reels_media/?reel_ids={}", reel.replace(':', "%3A")), cookie).await?;
    from_reel(&data, only.as_deref(), url)
}

fn from_reel(data: &Value, only: Option<&str>, url: String) -> Result<Post, String> {
    let reel = data
        .pointer("/reels_media/0")
        .ok_or("That story is gone. Stories disappear after 24 hours.")?;
    let all = reel.get("items").and_then(Value::as_array).cloned().unwrap_or_default();
    // The one the link names comes first; the rest of the day follows.
    let named = |m: &Value| only.is_some_and(|id| text(m, "/id").split('_').next() == Some(id) || number_text(m, "pk") == id);
    let (mut first, rest): (Vec<Value>, Vec<Value>) = all.into_iter().partition(named);
    first.extend(rest);
    let items: Vec<Item> = first.iter().filter_map(|m| api_item(m, true)).collect();
    if items.is_empty() {
        return Err("That story is gone. Stories disappear after 24 hours.".into());
    }
    Ok(Post {
        site: Platform::Instagram,
        sound: None,
        id: number_text(reel, "id"),
        url,
        owner: text(reel, "/user/username"),
        avatar: text(reel, "/user/profile_pic_url"),
        caption: text(reel, "/title"),
        story: true,
        items,
    })
}

/// Ids come as numbers or as text, depending on the answer.
fn number_text(v: &Value, key: &str) -> String {
    match v.get(key) {
        Some(Value::String(s)) => s.clone(),
        Some(Value::Number(n)) => n.to_string(),
        _ => String::new(),
    }
}

fn api_item(m: &Value, story: bool) -> Option<Item> {
    let best = |path: &str| {
        m.pointer(path)
            .and_then(Value::as_array)
            .and_then(|all| all.iter().max_by_key(|c| number(c, "/width")).cloned())
    };
    let picture = best("/image_versions2/candidates");
    let film = best("/video_versions");
    let from = film.as_ref().or(picture.as_ref())?;
    let url = text(from, "/url");
    (!url.is_empty()).then(|| Item {
        video: film.is_some(),
        url,
        thumb: picture.as_ref().map(|p| text(p, "/url")).unwrap_or_default(),
        width: number(from, "/width"),
        height: number(from, "/height"),
        duration: m.get("video_duration").and_then(Value::as_f64).unwrap_or(0.0),
        taken: if story { number(m, "/taken_at") } else { 0 },
    })
}

/// A post's code is its number written in base 64. Private posts carry a key
/// after the first eleven letters.
fn media_id(code: &str) -> Option<u128> {
    const LETTERS: &str = "ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789-_";
    code.chars().take(11).try_fold(0u128, |n, c| Some(n * 64 + LETTERS.find(c)? as u128))
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn links_are_told_apart() {
        let post = |c: &str| Some(Link::Post(c.into()));
        assert_eq!(parse("https://www.instagram.com/p/BQ0eAlwhDrw/?img_index=2"), post("BQ0eAlwhDrw"));
        assert_eq!(parse("https://www.instagram.com/reel/abc_-1/"), post("abc_-1"));
        assert_eq!(parse("https://www.instagram.com/nasa/p/abc/"), post("abc"));
        assert_eq!(parse("https://www.instagram.com/stories/nasa/123/"), Some(Link::Story("nasa".into(), Some("123".into()))));
        assert_eq!(parse("https://www.instagram.com/stories/nasa/"), Some(Link::Story("nasa".into(), None)));
        assert_eq!(parse("https://www.instagram.com/stories/highlights/99/"), Some(Link::Highlight("99".into())));
        assert_eq!(parse("https://www.instagram.com/nasa/"), None);
        assert_eq!(parse("https://www.instagram.com/stories/a%26b/"), None);
    }

    #[test]
    fn a_code_is_a_number() {
        assert_eq!(media_id("BA"), Some(64));
        assert_eq!(media_id("B?"), None);
        assert_eq!(media_id("BQ0eAlwhDrw"), media_id("BQ0eAlwhDrwPRIVATEKEY"));
    }

    #[test]
    fn a_mixed_post_keeps_its_order_and_largest_picture() {
        let inner = serde_json::json!({"gql_data": {"shortcode_media": {
            "owner": {"username": "nasa", "profile_pic_url": "a"},
            "edge_media_to_caption": {"edges": [{"node": {"text": "Moon \"up\""}}]},
            "edge_sidecar_to_children": {"edges": [
                {"node": {"is_video": false, "display_url": "small", "dimensions": {"width": 1080, "height": 1350},
                          "display_resources": [{"src": "s", "config_width": 640}, {"src": "big", "config_width": 1080}]}},
                {"node": {"is_video": true, "video_url": "film", "display_url": "cover"}},
                {"node": {"is_video": true, "display_url": "no file"}}
            ]}}}}).to_string();
        let page = format!("<script>x({{\"contextJSON\":{},\"b\":1}})</script>", serde_json::to_string(&inner).unwrap());
        let post = from_embed(&page, "abc").unwrap();
        assert_eq!((post.owner.as_str(), post.caption.as_str()), ("nasa", "Moon \"up\""));
        assert_eq!(post.items.iter().map(|i| i.url.as_str()).collect::<Vec<_>>(), ["big", "film"]);
        assert!(!post.is_single_video());
        assert!(from_embed("<html>gone</html>", "abc").is_none());
    }

    #[test]
    fn the_story_a_link_names_comes_first() {
        let data = serde_json::json!({"reels_media": [{"id": 5, "user": {"username": "nasa"}, "items": [
            {"pk": "1", "id": "1_5", "taken_at": 100, "image_versions2": {"candidates": [{"url": "p", "width": 720, "height": 1280}]}},
            {"pk": "2", "id": "2_5", "video_versions": [{"url": "lo", "width": 480}, {"url": "hi", "width": 720}],
             "image_versions2": {"candidates": [{"url": "c", "width": 720}]}, "video_duration": 9.5}
        ]}]});
        let post = from_reel(&data, Some("2"), String::new()).unwrap();
        assert_eq!(post.items[0].url, "hi");
        assert_eq!((post.items[1].video, post.items[1].taken), (false, 100));
        assert!(from_reel(&serde_json::json!({"reels_media": []}), None, String::new()).is_err());
    }

    /// cargo test --lib -- --ignored --nocapture instagram_shows
    #[tokio::test]
    #[ignore = "hits the network"]
    async fn instagram_shows_a_post_without_a_login() {
        let post = public("BQ0eAlwhDrw").await.expect("the embed page has the post");
        eprintln!("{post:?}");
        assert_eq!(post.items.len(), 3);
    }
}
