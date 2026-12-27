//! Deezer links. Its audio is locked like Spotify's, so only the names come
//! from Deezer (its public API, no key) and the songs are matched on YouTube
//! Music by src/spotify.rs.

use crate::spotify::{client, link_from, text, Collection, Kind, Link, Track};
use serde_json::Value;

const API: &str = "https://api.deezer.com";
const PAGE: usize = 100;
const MISSING: &str = "That Deezer link doesn't exist, or it's private.";

/// Reads `deezer.com/(xx/)track/<id>`, the same for albums and playlists.
fn parse(url: &str) -> Option<Link> {
    let after = url.trim().split_once("://")?.1;
    let (host, path) = after.split_once('/')?;
    if !matches!(host.to_ascii_lowercase().as_str(), "deezer.com" | "www.deezer.com") {
        return None;
    }
    let mut segs = path.split(['?', '#']).next()?.split('/').filter(|s| !s.is_empty()).peekable();
    // The language, "tr" or "pt-br".
    if segs.peek().is_some_and(|s| s.len() == 2 || s.as_bytes().get(2) == Some(&b'-')) {
        segs.next();
    }
    let (kind, id) = (segs.next()?, segs.next()?);
    let valid = !id.is_empty() && id.chars().all(|c| c.is_ascii_digit());
    valid.then(|| link_from(kind, id)).flatten()
}

/// The Share button's short links (link.deezer.com) redirect to the real one.
pub async fn resolve(url: &str) -> Result<Link, String> {
    if let Some(link) = parse(url) {
        return Ok(link);
    }
    let res = client()?
        .get(url.trim())
        .send()
        .await
        .map_err(|_| "Couldn't open that Deezer link.".to_string())?;
    parse(res.url().as_str())
        .ok_or_else(|| "That isn't a Deezer song, album or playlist link.".to_string())
}

/// One API answer. Deezer says what went wrong inside a 200.
async fn ask(path: &str) -> Result<Value, String> {
    let data: Value = client()?
        .get(format!("{API}{path}"))
        .send()
        .await
        .and_then(|r| r.error_for_status())
        .map_err(|_| "Couldn't reach Deezer. Try again.".to_string())?
        .json()
        .await
        .map_err(|_| "Couldn't reach Deezer. Try again.".to_string())?;
    match data.get("error") {
        // 4 is "quota limit exceeded": 50 requests in 5 seconds.
        Some(e) if e.get("code").and_then(Value::as_u64) == Some(4) => {
            Err("Deezer is busy. Try again in a few seconds.".into())
        }
        Some(_) => Err(MISSING.into()),
        None => Ok(data),
    }
}

pub async fn track(id: &str) -> Result<Track, String> {
    track_from(&ask(&format!("/track/{id}")).await?, None).ok_or_else(|| MISSING.to_string())
}

/// A song on its own names every artist; inside a list only the main one.
fn track_from(t: &Value, cover: Option<&str>) -> Option<Track> {
    let id = t.get("id")?.as_u64()?.to_string();
    let title = Some(text(t, "title")).filter(|s| !s.is_empty())?;
    let artists = match t.get("contributors").and_then(Value::as_array) {
        Some(all) if !all.is_empty() => all.iter().map(|a| text(a, "name")).collect(),
        _ => t.get("artist").map(|a| vec![text(a, "name")]).unwrap_or_default(),
    };
    Some(Track {
        url: format!("https://www.deezer.com/track/{id}"),
        id,
        title,
        artists: artists.into_iter().filter(|n| !n.is_empty()).collect(),
        duration: t.get("duration").and_then(Value::as_f64).unwrap_or(0.0),
        cover: t
            .pointer("/album/cover_big")
            .and_then(Value::as_str)
            .or(cover)
            .map(str::to_string),
    })
}

pub async fn collection(link: &Link) -> Result<Collection, String> {
    let base = format!("/{}/{}", link.kind.path(), link.id);
    let about = ask(&base).await?;
    let picture = if link.kind == Kind::Album { "cover_big" } else { "picture_big" };
    let cover = about.get(picture).and_then(Value::as_str);

    let mut tracks = Vec::new();
    let mut index = 0;
    loop {
        let page = ask(&format!("{base}/tracks?limit={PAGE}&index={index}")).await?;
        let rows = page.get("data").and_then(Value::as_array).cloned().unwrap_or_default();
        tracks.extend(rows.iter().filter_map(|t| track_from(t, cover)));
        index += PAGE;
        if rows.is_empty() || page.get("next").is_none() {
            break;
        }
    }
    if tracks.is_empty() {
        return Err("That Deezer list is empty, or it's private.".into());
    }
    Ok(Collection { id: link.id.clone(), title: text(&about, "title"), tracks })
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn links_are_read_in_every_shape() {
        let track = Some(Link { kind: Kind::Track, id: "3135556".into() });
        assert_eq!(parse("https://www.deezer.com/track/3135556"), track);
        assert_eq!(parse("https://www.deezer.com/tr/track/3135556?utm_source=deezer"), track);
        assert_eq!(parse("https://deezer.com/pt-br/track/3135556"), track);
        assert_eq!(parse("https://www.deezer.com/en/album/302127").map(|l| l.kind), Some(Kind::Album));
        assert_eq!(parse("https://www.deezer.com/en/artist/27"), None);
        assert_eq!(parse("https://www.deezer.com/track/12?x/../../album"), Some(Link { kind: Kind::Track, id: "12".into() }));
        assert_eq!(parse("https://www.deezer.com/track/abc"), None);
        assert_eq!(parse("https://evildeezer.com/track/3135556"), None);
    }

    /// cargo test --lib -- --ignored --nocapture deezer_finds
    #[tokio::test]
    #[ignore = "hits the network"]
    async fn deezer_finds_the_original_on_youtube_music() {
        crate::groq::init(None, None);
        let song = track("3135556").await.unwrap();
        let m = crate::spotify::find(&song).await.unwrap();
        eprintln!("{} → {:?}", song.file_title(), m.candidate);
        assert!(m.candidate.artists.contains("Daft Punk"));

        for (url, count) in [
            ("https://www.deezer.com/album/302127", 14),
            ("https://www.deezer.com/tr/playlist/13459124763", 101),
        ] {
            let list = collection(&resolve(url).await.unwrap()).await.unwrap();
            eprintln!("{}: {} songs, {:?}", list.title, list.tracks.len(), list.tracks[0]);
            assert!(list.tracks.len() >= count && list.tracks.iter().all(|t| t.cover.is_some()));
            for t in list.tracks.iter().take(6) {
                eprintln!("  {} → {:?}", t.file_title(), crate::spotify::find(t).await.map(|m| m.candidate.title));
            }
        }
        assert_eq!(track("99999999999").await.unwrap_err(), MISSING);
    }
}
