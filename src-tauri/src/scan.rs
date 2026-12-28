/// Finding downloadable media on a page that is not itself a video page.
///
/// The tabs everywhere else in this app start from a link that *is* the thing
/// you want. This one starts from a link that merely *contains* things you
/// want: an article with embeds, a course page, an archive listing. yt-dlp
/// cannot be handed that URL directly and asked to work it out — measured, it
/// answers "Unsupported URL" on most such pages, and on the ones it does
/// handle it returns exactly one item even when the page holds several.
///
/// So there are two passes, and they are genuinely different techniques:
///
///   quick — hand the page to yt-dlp as-is and let its generic extractor look
///           for an embedded player. One request, a few seconds, no risk of
///           annoying anyone. Finds nothing on most pages, which is fine.
///
///   deep  — fetch the page ourselves, pull every link out of the HTML, and
///           ask yt-dlp which of them it recognises.
///
/// The deep pass sounds like a crawler and is not one, for one measured
/// reason: `--use-extractors default,-generic` makes yt-dlp reject a URL it
/// does not recognise *by its shape alone*, with no network request at all.
/// Feeding it eighty links from a page costs eighty pattern matches and a
/// handful of real requests — only to the links that were already going to a
/// known media site. That is why this does not hammer the site it scanned.
///
/// Everything goes through a single yt-dlp process via a batch file, so this
/// is one spawn regardless of how many links the page had.
use serde::Serialize;
use std::collections::BTreeSet;

use crate::ytdlp;

/// How long to wait for the page itself. Short on purpose: this is one request
/// to one server, and a page that has not answered in this long is not going
/// to produce a useful scan either.
const PAGE_TIMEOUT: std::time::Duration = std::time::Duration::from_secs(20);

/// Cap on links handed to yt-dlp in the deep pass.
///
/// Not a politeness limit — rejection is free, so the cost of a large page is
/// paid in pattern matching, not requests. It is a latency limit, and it is
/// the only real lever on how long a scan takes: measured against a channel
/// page, a link yt-dlp *recognises* costs about 1.2s to look up, while one it
/// does not costs nothing. 300 candidates that all turn out to be real is a
/// six-minute wait; this keeps the worst case near two.
const MAX_CANDIDATES: usize = 120;

/// How many entries to take from any one link that turns out to be a playlist
/// or a channel.
///
/// Measured, and the reason this exists: a channel link sitting in the page's
/// footer expanded to 609 rows from a page that had 30 videos on it. The page
/// is the subject of the scan — a channel linked from it is a different
/// subject, and swamping the list with it buries what was actually there.
const ITEMS_PER_COLLECTION: &str = "1:5";

/// A page is HTML, and HTML is the only thing worth parsing here. A link that
/// points straight at a 400 MB video file should not be downloaded in order to
/// discover that it was not a web page.
const MAX_PAGE_BYTES: usize = 8 * 1024 * 1024;

/// One thing found on the page that yt-dlp can actually fetch.
#[derive(Serialize, Clone, Debug)]
#[serde(rename_all = "camelCase")]
pub struct Found {
    /// The URL to hand to the normal download path.
    pub url: String,
    pub title: String,
    /// Seconds. Zero when the site did not say, which is common on a flat
    /// listing and is not an error.
    pub duration: f64,
    pub uploader: String,
    /// Which site this turned out to live on, for the row's second line.
    pub site: String,
    /// How this was found, so the row can say why it is in the list. The user
    /// asked for this explicitly: they want to know what they are looking at.
    pub how: Origin,
    /// A small picture for the row; empty when the site gave none.
    pub thumbnail: String,
}

#[derive(Serialize, Clone, Copy, Debug, PartialEq, Eq)]
#[serde(rename_all = "lowercase")]
pub enum Origin {
    /// Found by yt-dlp's own generic extractor — an embedded player.
    Embedded,
    /// Found as a link in the page's HTML that yt-dlp recognised.
    Linked,
}

/// Pulls every candidate URL out of a page's HTML.
///
/// Deliberately not an HTML parser. A real parser buys correctness on
/// malformed markup, and this does not need it: the goal is to over-collect
/// cheaply and let yt-dlp be the judge of what is real. A missed link costs a
/// result; a bogus one costs a free pattern-match rejection. The asymmetry is
/// the whole design.
///
/// Collected from `href="..."` and `src="..."` — the second matters because
/// embeds live in `<iframe src>`, which is exactly the case this feature is
/// for.
fn harvest_links(html: &str, base: &url_lite::Base) -> Vec<String> {
    // BTreeSet: deduplicates and gives a stable order, so two scans of the
    // same page list their results the same way.
    let mut out = BTreeSet::new();

    // `content=` carries og:video and twitter:player embeds, and the JSON keys
    // a page's structured data names its video with. Those two hold any text
    // too, so only absolute addresses are taken from them.
    for attr in ["href=", "src=", "content=", "\"embedUrl\":", "\"contentUrl\":"] {
        let absolute_only = !matches!(attr, "href=" | "src=");
        let mut rest = html;
        while let Some(at) = rest.find(attr) {
            rest = &rest[at + attr.len()..];
            let Some(quote) = rest.chars().next() else { break };
            if quote != '"' && quote != '\'' {
                continue;
            }
            let Some(end) = rest[1..].find(quote) else { break };
            let raw = decode_entities(&rest[1..1 + end]).replace("\\/", "/");
            rest = &rest[1 + end..];

            if absolute_only && !raw.starts_with("http") {
                continue;
            }
            if let Some(abs) = base.resolve(&raw) {
                out.insert(abs);
            }
        }
    }

    // Sites that render their listings from JSON rather than anchors — YouTube
    // is the obvious one — ship no href for the videos on the page at all.
    // Measured: a channel's video page yields its links only this way.
    for cap in find_all_video_ids(html) {
        out.insert(format!("https://www.youtube.com/watch?v={cap}"));
    }

    out.into_iter().collect()
}

/// Pulls `"videoId":"..."` values out of a page's embedded JSON.
///
/// Narrow on purpose. This is not a general "find ids in JSON" pass — that
/// would invent URLs for every site that happens to use the word. It handles
/// the one case measured to need it, and anything else goes through the
/// ordinary link harvest.
fn find_all_video_ids(html: &str) -> Vec<String> {
    const KEY: &str = "\"videoId\":\"";
    let mut out = Vec::new();
    let mut rest = html;

    while let Some(at) = rest.find(KEY) {
        rest = &rest[at + KEY.len()..];
        let Some(end) = rest.find('"') else { break };
        let id = &rest[..end];
        // YouTube ids are exactly 11 URL-safe characters. Checking that keeps
        // a truncated or unrelated value from becoming a dead row.
        if id.len() == 11 && id.chars().all(|c| c.is_ascii_alphanumeric() || c == '_' || c == '-') {
            out.push(id.to_string());
        }
        rest = &rest[end..];
    }

    out
}

/// Undoes the HTML escaping an attribute value carries.
///
/// `href="...?v=x&amp;t=1"` is the *correct* way to write that link in HTML,
/// so this is not a rare malformed case — it is what a well-formed page looks
/// like. Feeding the raw text to yt-dlp passes a literal "&amp;t=1" as part of
/// the query string, which happens to be harmless on YouTube and is not on a
/// site that reads its parameters.
fn decode_entities(raw: &str) -> String {
    // &amp; last: decoding it first would turn "&amp;lt;" into "<" instead of
    // the literal "&lt;" the page actually meant.
    let mut raw = raw.to_string();
    // "&#039;" and "&#x27;", which many news sites write into their titles.
    let mut from = 0;
    while let Some(at) = raw[from..].find("&#").map(|i| i + from) {
        let end = raw[at..].find(';').filter(|e| *e <= 9);
        let code = end.map(|e| raw[at + 2..at + e].to_ascii_lowercase());
        let c = code.and_then(|c| match c.strip_prefix('x') {
            Some(hex) => u32::from_str_radix(hex, 16).ok(),
            None => c.parse().ok(),
        });
        if let (Some(c), Some(end)) = (c.and_then(char::from_u32), end) {
            raw.replace_range(at..=at + end, &c.to_string());
        }
        // Past this one either way: what it decoded to is text, not markup.
        from = at + raw[at..].chars().next().map_or(1, char::len_utf8);
    }
    raw.replace("&quot;", "\"")
        .replace("&apos;", "'")
        .replace("&lt;", "<")
        .replace("&gt;", ">")
        .replace("&amp;", "&")
}

/// Just enough URL handling to turn a page-relative link into an absolute one.
///
/// A whole URL crate would be a dependency for this one job. What is needed is
/// narrow: keep absolute http(s) links, resolve root-relative and
/// path-relative ones against the page, and drop everything else — mailto,
/// javascript, data, fragments.
mod url_lite {
    pub struct Base {
        /// e.g. "https://example.com"
        origin: String,
        /// e.g. "https://example.com/docs/" — always ends in a slash.
        dir: String,
    }

    impl Base {
        pub fn of(page_url: &str) -> Option<Base> {
            let scheme_end = page_url.find("://")? + 3;
            let after = &page_url[scheme_end..];
            let host_len = after.find('/').unwrap_or(after.len());
            let origin = page_url[..scheme_end + host_len].to_string();

            let full = page_url.split(['?', '#']).next().unwrap_or(page_url);
            let dir = match full.rfind('/') {
                // rfind lands on the slash after the host when there is no
                // path, which is still the right directory.
                Some(i) if i >= scheme_end => full[..=i].to_string(),
                _ => format!("{origin}/"),
            };

            Some(Base { origin, dir })
        }

        pub fn resolve(&self, raw: &str) -> Option<String> {
            let raw = raw.trim();
            if raw.is_empty() || raw.starts_with('#') {
                return None;
            }

            // Protocol-relative: //host/path inherits the page's scheme.
            if let Some(hostless) = raw.strip_prefix("//") {
                let scheme = self.origin.split("://").next()?;
                return Some(format!("{scheme}://{hostless}"));
            }

            if raw.starts_with("http://") || raw.starts_with("https://") {
                return Some(raw.to_string());
            }

            // Any other scheme (mailto:, javascript:, data:, tel:) is not a
            // page and never a video.
            if raw.contains(':') && raw.split(':').next().is_some_and(|s| !s.contains('/')) {
                return None;
            }

            if let Some(path) = raw.strip_prefix('/') {
                return Some(format!("{}/{}", self.origin, path));
            }

            Some(format!("{}{}", self.dir, raw))
        }
    }
}

/// Fetches the page's HTML.
///
/// Sends a browser User-Agent. Not to disguise anything — the request is one
/// GET for one page the user explicitly pasted — but because a plain library
/// UA is served a different page, or none, by enough sites to make the feature
/// look broken when it is not.
async fn get(url: &str) -> Result<reqwest::Response, String> {
    let client = reqwest::Client::builder()
        .timeout(PAGE_TIMEOUT)
        .user_agent(
            "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 \
             (KHTML, like Gecko) Chrome/143.0.0.0 Safari/537.36",
        )
        .build()
        .map_err(|_| "Could not start the scan.".to_string())?;

    client
        .get(url)
        .send()
        .await
        .map_err(|_| "Couldn't open that page. Check the link, or your connection.".to_string())
}

/// Takes the copy-protected and the dead streams out of `rows`; true when any
/// was copy-protected. A page often names its streams before anything plays them, so each
/// playlist is asked. One that doesn't answer keeps its row: it may only want
/// the page's sign-in, which the download can offer and this can't.
async fn drop_locked(rows: Vec<Found>) -> (Vec<Found>, bool) {
    let checks: Vec<_> = rows
        .iter()
        .map(|row| {
            let url = row.url.clone();
            is_playlist(&url).then(|| {
                tokio::spawn(async move {
                    let answer = get(&url).await.ok()?;
                    // Gone for good: news sites leave run-out addresses in
                    // their pages, and a row for one can only fail.
                    let gone = matches!(answer.status().as_u16(), 404 | 410);
                    let text = answer.text().await.ok()?;
                    Some((gone, is_locked_playlist(&text), text.contains("#EXTINF"), text.contains("#EXT-X-STREAM-INF")))
                })
            })
        })
        .collect();
    let (mut open, mut any) = (Vec::new(), false);
    let mut masters = std::collections::HashSet::new();
    for (row, check) in rows.into_iter().zip(checks) {
        let (gone, locked, pieces, master) = match check {
            Some(check) => check.await.ok().flatten().unwrap_or_default(),
            None => Default::default(),
        };
        any |= locked;
        if master && !locked {
            masters.insert(owner(&row.url).to_string());
        }
        if !locked && !gone {
            open.push((row, pieces && !master));
        }
    }
    // One quality of a stream whose full playlist is in the list too. Players
    // sign those addresses anew each time, so they can't be matched by name.
    let open = open.into_iter().filter(|(row, one)| !(*one && masters.contains(owner(&row.url)))).map(|(row, _)| row).collect();
    (open, any)
}

/// The last two labels of an address's host: who serves it.
fn owner(url: &str) -> &str {
    let host = url.split('/').nth(2).unwrap_or("");
    host.rmatch_indices('.').nth(1).map_or(host, |(i, _)| &host[i + 1..])
}

/// A link to an account, not to a video: the "follow us" row in a page's foot.
/// yt-dlp would open the whole account, and its latest videos turned up as if
/// they were on the page.
fn is_profile(url: &str) -> bool {
    let bare = url.split(['?', '#']).next().unwrap_or(url);
    let mut parts = bare.split('/').skip(3).filter(|p| !p.is_empty());
    let (first, second) = (parts.next().unwrap_or(""), parts.next());
    match owner(url) {
        "youtube.com" => first.starts_with('@') || matches!(first, "channel" | "user" | "c"),
        "tiktok.com" => first.starts_with('@') && second.is_none(),
        "instagram.com" | "x.com" | "twitter.com" | "facebook.com" | "twitch.tv" | "vimeo.com" | "dailymotion.com" => {
            second.is_none() && !first.is_empty() && !first.bytes().all(|b| b.is_ascii_digit()) && first != "watch"
        }
        _ => false,
    }
}

/// Said when a page puts a "are you human" check in front of itself. That
/// check is the person's to pass, so the way on is a tab they can see.
/// src/lib/find.ts knows this sentence.
pub const ROBOT: &str = "This page wants to check that you're human first.";

async fn fetch_page(url: &str) -> Result<String, String> {
    let response = get(url).await?;
    if response.headers().get("cf-mitigated").is_some_and(|v| v == "challenge") {
        return Err(ROBOT.into());
    }

    if !response.status().is_success() {
        return Err(match response.status().as_u16() {
            401 | 403 => "That page needs you to be signed in, so it can't be scanned.".to_string(),
            404 => "That page isn't there any more.".to_string(),
            429 => "The site is asking us to slow down. Try again in a minute.".to_string(),
            _ => "That page wouldn't open.".to_string(),
        });
    }

    // A link straight to a big media file is not a page to scan. Checking the
    // declared type first avoids pulling the file down to find that out.
    // map_or rather than is_none_or: the latter is newer than this crate's
    // stated minimum Rust version, and a warning nobody can act on is a
    // warning people learn to scroll past.
    let is_html = response
        .headers()
        .get(reqwest::header::CONTENT_TYPE)
        .and_then(|v| v.to_str().ok())
        .map_or(true, |t| t.contains("html") || t.contains("xml"));
    if !is_html {
        return Err("That link is a file, not a page. Paste it in the Link tab instead.".into());
    }

    let body = response
        .text()
        .await
        .map_err(|_| "That page couldn't be read.".to_string())?;

    Ok(body.chars().take(MAX_PAGE_BYTES).collect())
}

/// The quick pass: yt-dlp's own generic extractor, on the page as given.
///
/// Measured behaviour: finds an embedded player when there is an obvious one,
/// answers "Unsupported URL" otherwise, and never returns more than one item.
/// Both outcomes are normal, so a failure here is not surfaced as an error —
/// it just means the deep pass has something to do.
///
/// The one failure worth passing on is a site yt-dlp knows to be locked.
pub async fn quick(page_url: &str) -> Result<Vec<Found>, String> {
    let args = vec![
        "-J".into(),
        "--flat-playlist".into(),
        "--ignore-errors".into(),
        "--no-warnings".into(),
        page_url.to_string(),
    ];

    let stdout = match ytdlp::run_ytdlp(args, crate::platform::Platform::Other).await {
        Ok(stdout) => stdout,
        Err(e) if e == crate::platform::LOCKED => return Err(e),
        Err(_) => return Ok(Vec::new()),
    };

    let Ok(value) = serde_json::from_str::<serde_json::Value>(&stdout) else {
        return Ok(Vec::new());
    };

    // The generic extractor answers either with one item or with a playlist
    // wrapper; both shapes show up, so handle both rather than assuming.
    Ok(match value.get("entries").and_then(|e| e.as_array()) {
        Some(entries) => entries
            .iter()
            .filter_map(|e| {
                let mut f = found_from(e, Origin::Embedded)?;
                // Players on an ordinary page all carry the page's address:
                // each row needs its own file, or they'd be one and the same.
                if entries.len() > 1 && f.url.trim_end_matches('/') == page_url.trim_end_matches('/') {
                    let best = e.get("formats").and_then(|x| x.as_array()).and_then(|x| x.last());
                    let own = best.and_then(|b| b.get("manifest_url").or_else(|| b.get("url"))).or_else(|| e.get("url"));
                    f.url = own.and_then(|u| u.as_str()).filter(|u| u.starts_with("http"))?.to_string();
                }
                Some(f)
            })
            .collect(),
        None => found_from(&value, Origin::Embedded).into_iter().collect(),
    })
}

/// Told about each video the moment it is known, so rows appear one by one
/// instead of all at the end.
pub type Report = std::sync::Arc<dyn Fn(&Found) + Send + Sync>;

/// The deep pass: harvest the page's links, then ask yt-dlp which it knows.
pub async fn deep(page_url: &str, report: Report) -> Result<Vec<Found>, String> {
    let html = fetch_page(page_url).await?;

    let base = url_lite::Base::of(page_url)
        .ok_or_else(|| "That doesn't look like a web address.".to_string())?;

    let mut candidates = harvest_links(&html, &base);

    // Files the page names directly (a <video src>, a player's config in a
    // script). The probe below turns these away — it runs with the generic
    // extractor off — so they become rows here.
    let mut direct: Vec<String> = candidates.iter().filter(|u| is_direct_media(u)).cloned().collect();
    direct.extend(media_urls_in(&html));
    let known = described(&html, page_url);
    direct.extend(known.iter().map(|k| k.media.clone()).filter(|u| u.starts_with("http")));
    let (mut out, locked) = drop_locked(direct_rows(direct, &title_of(&html))).await;
    name_rows(&mut out, &known, &html);
    out.iter().for_each(|f| report(f));

    // The page itself is not a candidate: the quick pass already tried it, and
    // including it here would re-run the generic extractor that pass exists for.
    candidates.retain(|c| {
        !is_direct_media(c) && (!is_profile(c) || owner(c) == owner(page_url)) && c.trim_end_matches('/') != page_url.trim_end_matches('/')
    });

    // Sort likely media links to the front *before* the cap. The harvest is
    // alphabetical, so without this a page whose fonts and CDN assets sort
    // early would spend the whole budget on them and drop the videos — which
    // is exactly what a 300-link page was measured doing.
    candidates.sort_by_key(|u| !looks_like_media(u));
    // The same YouTube video linked with a start time or a list beside it
    // would be looked up once per address, seconds each.
    let mut once = std::collections::HashSet::new();
    candidates.retain(|u| match u.split_once("youtube.com/watch?") {
        Some((_, query)) => once.insert(query.split(['&', '#']).find(|p| p.starts_with("v=")).unwrap_or(query).to_string()),
        None => true,
    });
    let own = same_site_videos(&candidates, page_url);
    candidates.truncate(MAX_CANDIDATES);

    if !candidates.is_empty() {
        let mut found = probe_candidates(&candidates, report.clone()).await;
        // A site yt-dlp doesn't know: its video pages are opened here instead.
        if !found.iter().any(|f| owner(&f.url) == owner(page_url)) {
            found.extend(follow(own, report).await);
        }
        let have: std::collections::HashSet<String> = out.iter().map(|f| f.url.clone()).collect();
        out.extend(found.into_iter().filter(|f| !have.contains(&f.url)));
    }
    if locked && out.is_empty() {
        return Err(crate::platform::LOCKED.into());
    }
    Ok(out)
}

/// How many of a site's own video pages are opened to look inside.
const MAX_FOLLOWED: usize = 24;

/// Links to the same site that look like pages of single videos, in the order
/// they were given.
fn same_site_videos(links: &[String], page_url: &str) -> Vec<String> {
    let page = page_url.split(['?', '#']).next().unwrap_or(page_url).trim_end_matches('/');
    let mut seen = std::collections::HashSet::new();
    links
        .iter()
        .map(|u| u.split('#').next().unwrap_or(u))
        .filter(|u| owner(u) == owner(page_url) && looks_like_media(u))
        .filter(|u| {
            let path = u.split('?').next().unwrap_or(u).trim_end_matches('/');
            // A name or a number at the end, not a section ("/videos").
            let last = path.rsplit('/').next().unwrap_or("");
            path != page && (last.len() >= 15 || last.bytes().filter(u8::is_ascii_digit).count() >= 4 || u.contains("?v="))
        })
        .filter(|u| seen.insert(u.trim_end_matches('/').to_string()))
        .take(MAX_FOLLOWED)
        .map(String::from)
        .collect()
}

/// Opens a site's own video pages, a few at a time, and takes the one video
/// each is about. For the many sites yt-dlp has never heard of, a page that
/// lists videos has nothing playable on it: only these do.
async fn follow(pages: Vec<String>, report: Report) -> Vec<Found> {
    let hands: Vec<_> = deal(&pages, 6)
        .into_iter()
        .map(|hand| {
            let report = report.clone();
            tokio::spawn(async move {
                let mut out = Vec::new();
                for page in hand {
                    let Ok(Ok(html)) = tokio::time::timeout(std::time::Duration::from_secs(8), fetch_page(&page)).await else {
                        continue;
                    };
                    let (rows, _) = drop_locked(main_video(&html, &page).into_iter().collect()).await;
                    rows.iter().for_each(|f| report(f));
                    out.extend(rows);
                }
                out
            })
        })
        .collect();
    let mut out = Vec::new();
    for hand in hands {
        out.extend(hand.await.unwrap_or_default());
    }
    out
}

/// The video a page is about: what its structured data describes, else the
/// first media file it names.
fn main_video(html: &str, page: &str) -> Option<Found> {
    let known = described(html, page);
    let media = match known.iter().find(|k| k.media.starts_with("http")) {
        Some(k) => vec![k.media.clone()],
        None => media_urls_in(html),
    };
    let title = meta(html, "og:title").unwrap_or_else(|| title_of(html));
    let mut rows = direct_rows(media, &title);
    rows.truncate(1);
    name_rows(&mut rows, &known, html);
    rows.pop().map(|row| Found { how: Origin::Linked, ..row })
}

/// A video as a page's structured data (schema.org) describes it.
#[derive(Debug, Default, Clone, PartialEq, serde::Deserialize)]
#[serde(default)]
pub struct Described {
    #[serde(rename = "url")]
    media: String,
    title: String,
    thumbnail: String,
    duration: f64,
}

/// Every VideoObject in the page's JSON-LD. Some sites give a page of
/// their own as the file's address, which is no file.
fn described(html: &str, page: &str) -> Vec<Described> {
    fn text(v: Option<&serde_json::Value>) -> String {
        match v {
            Some(serde_json::Value::String(s)) => decode_entities(s.trim()),
            Some(serde_json::Value::Array(a)) => text(a.first()),
            Some(o @ serde_json::Value::Object(_)) => text(o.get("url")),
            _ => String::new(),
        }
    }
    fn walk(v: &serde_json::Value, out: &mut Vec<Described>) {
        match v {
            serde_json::Value::Array(a) => a.iter().for_each(|x| walk(x, out)),
            serde_json::Value::Object(o) => {
                let kind = o.get("@type").map(|t| t.to_string()).unwrap_or_default();
                if kind.contains("VideoObject") {
                    out.push(Described {
                        media: text(o.get("contentUrl")),
                        title: text(o.get("name")),
                        thumbnail: text(o.get("thumbnailUrl")),
                        duration: iso_seconds(&text(o.get("duration"))),
                    });
                }
                o.values().for_each(|x| walk(x, out));
            }
            _ => {}
        }
    }
    let mut out: Vec<Described> = Vec::new();
    for part in html.split("application/ld+json").skip(1) {
        let Some((_, rest)) = part.split_once('>') else { continue };
        let body = rest.split("</script").next().unwrap_or("");
        // Sites paste raw line breaks into their strings, which JSON forbids.
        let body: String = body.chars().map(|c| if c.is_control() { ' ' } else { c }).collect();
        if let Ok(v) = serde_json::from_str(body.trim()) {
            walk(&v, &mut out);
        }
    }
    out.iter_mut().filter(|k| !is_direct_media(&k.media) && owner(&k.media) == owner(page)).for_each(|k| k.media.clear());
    out
}

/// "PT1H2M3S" in seconds; 0 for anything else.
fn iso_seconds(raw: &str) -> f64 {
    let Some((_, time)) = raw.split_once('T') else { return 0.0 };
    let (mut total, mut n) = (0.0, String::new());
    for c in time.chars() {
        let unit = match c {
            'H' => 3600.0,
            'M' => 60.0,
            'S' => 1.0,
            _ => {
                n.push(c);
                continue;
            }
        };
        total += n.parse::<f64>().unwrap_or(0.0) * unit;
        n.clear();
    }
    total
}

/// A `<meta>` tag's content by its property or name.
fn meta(html: &str, name: &str) -> Option<String> {
    html.split("<meta").skip(1).find_map(|rest| {
        let tag = &rest[..rest.find('>')?];
        let is = |key| attr(tag, key).is_some_and(|v| v == name);
        (is("property") || is("name")).then(|| attr(tag, "content"))?
    })
    .and_then(|v| clean_field(&decode_entities(&v)))
}

/// Gives rows found as bare addresses their own name, picture and length:
/// from what the page says about that address, else a lone row takes the
/// page's picture, and several are told apart by their file names.
fn name_rows(rows: &mut [Found], known: &[Described], html: &str) {
    let bare = |u: &str| u.split(['?', '#']).next().unwrap_or(u).to_string();
    let alone = rows.len() == 1;
    for (i, row) in rows.iter_mut().enumerate() {
        let k = known.iter().find(|k| bare(&k.media) == bare(&row.url)).or(if alone && known.len() == 1 { known.first() } else { None });
        if let Some(k) = k {
            row.thumbnail = k.thumbnail.clone();
            row.duration = k.duration;
        }
        if alone && row.thumbnail.is_empty() {
            row.thumbnail = meta(html, "og:image").filter(|u| u.starts_with("http")).unwrap_or_default();
        }
        match k.filter(|k| !k.title.is_empty()) {
            Some(k) => row.title = k.title.clone(),
            None if alone => {}
            None => row.title = file_words(&row.url).unwrap_or_else(|| format!("{} ({})", row.title, i + 1)),
        }
    }
}

/// A file's name as words, when it has some: "Promo-V15-Desktop.mp4" is
/// "Promo V15", "a81f3c.mp4" is nothing.
fn file_words(url: &str) -> Option<String> {
    let words = stem_words(url);
    let real = |w: &&String| w.chars().count() > 2 && w.chars().all(char::is_alphabetic);
    (words.iter().filter(real).count() >= 2).then(|| words.join(" "))
}

/// The page's `<title>`, for rows that have no title of their own.
fn title_of(html: &str) -> String {
    let lower = html.to_ascii_lowercase();
    lower
        .find("<title")
        .and_then(|at| Some(at + lower[at..].find('>')? + 1))
        .and_then(|start| Some((start, start + lower[start..].find("</title")?)))
        .map(|(s, e)| decode_entities(html[s..e].trim()))
        .unwrap_or_else(|| "Untitled".to_string())
}


/// What the open tab reported: see `tabs::CAPTURE_JS`.
#[derive(serde::Deserialize)]
pub struct LivePage {
    #[serde(default)]
    page: String,
    title: String,
    /// Media elements (shadow roots included) and the page's own fetches.
    media: Vec<String>,
    /// Frames and declared embeds (og:video, twitter:player, embedUrl).
    frames: Vec<String>,
    /// The rendered document and its same-site frames, after scripts ran.
    #[serde(default)]
    html: String,
    /// What the tab's network traffic showed (`tabs::sniffed`): this sees
    /// cross-site frames and script-built players the page itself hides.
    #[serde(default)]
    pub sniffed: Vec<String>,
    /// A player on the page has decryption keys attached (EME).
    #[serde(default)]
    pub locked: bool,
    /// Streams whose playlist says they are encrypted (`tabs::LOCKED`): no
    /// row for those, they can't be downloaded.
    #[serde(default)]
    pub locked_urls: Vec<String>,
    /// What stands around each player: its heading, picture and length.
    #[serde(default)]
    about: Vec<Described>,
}

impl LivePage {
    /// Still behind Cloudflare's "are you human" page.
    pub fn is_robot_check(&self) -> bool {
        self.html.contains("/cdn-cgi/challenge-platform/") && self.html.contains("_cf_chl_opt")
    }
}

/// Everything the open tab shows: media elements, network traffic, media
/// addresses written anywhere in the rendered page, and — with `probe` —
/// whatever yt-dlp recognises among its frames, embeds and links (a listing
/// a script drew is only visible here). Probing costs yt-dlp time, so the
/// hidden-tab polling leaves it for its last read. The flag says whether a
/// copy-protected stream was left out.
pub async fn from_live(page: LivePage, probe: bool) -> (Vec<Found>, bool) {
    let title = clean_field(&page.title).unwrap_or_else(|| "Untitled".to_string());
    let media: Vec<String> = page
        .media
        .iter()
        .filter(|u| is_direct_media(u))
        .cloned()
        .chain(page.sniffed)
        .chain(media_urls_in(&page.html))
        .filter(|u| !page.locked_urls.contains(u))
        .collect();
    let mut out = direct_rows(media, &title);
    let mut locked = false;
    if probe {
        (out, locked) = drop_locked(out).await;
        let known: Vec<Described> = described(&page.html, &page.page).into_iter().chain(page.about).collect();
        name_rows(&mut out, &known, &page.html);
    }
    let mut seen: std::collections::HashSet<String> = out.iter().map(|f| f.url.clone()).collect();

    if probe {
        let base = url_lite::Base::of(&page.page);
        let mut links = base.as_ref().map(|b| harvest_links(&page.html, b)).unwrap_or_default();
        // The links the served page already had are the deep pass's to check
        // (Find runs both at once); this one takes only what scripts added.
        // Measured on a YouTube page: probing both sets twice took minutes.
        let key = |u: &str| u.split(['&', '#']).next().unwrap_or(u).to_string();
        let served: std::collections::HashSet<String> = match (&base, fetch_page(&page.page).await) {
            (Some(b), Ok(raw)) => harvest_links(&raw, b).iter().map(|u| key(u)).collect(),
            _ => Default::default(),
        };
        links.retain(|u| {
            !is_direct_media(u)
                && (!is_profile(u) || owner(u) == owner(&page.page))
                && !served.contains(&key(u))
                && u.trim_end_matches('/') != page.page.trim_end_matches('/')
        });
        links.sort_by_key(|u| !looks_like_media(u));
        let mut candidates = page.frames;
        candidates.extend(links);
        let mut once = std::collections::HashSet::new();
        candidates.retain(|u| once.insert(u.clone()));
        candidates.truncate(MAX_CANDIDATES);
        if !candidates.is_empty() {
            let found = probe_candidates(&candidates, std::sync::Arc::new(|_| {})).await;
            out.extend(found.into_iter().filter(|f| seen.insert(f.url.clone())));
        }
    }
    (out, locked)
}

/// Rows for direct media addresses: stream pieces out, a found stream's own
/// parts out, one row per address.
fn direct_rows(media: Vec<String>, title: &str) -> Vec<Found> {
    let mut seen = std::collections::HashSet::new();
    let media = media.into_iter().filter(|u| !is_piece(u) && !is_ad(u)).collect();
    one_each(drop_parts(media))
        .into_iter()
        .filter(|u| seen.insert(u.split('?').next().unwrap_or(u).to_string()))
        .map(|u| Found {
            site: u.split('/').nth(2).unwrap_or("").to_string(),
            url: u,
            title: title.to_string(),
            duration: 0.0,
            uploader: String::new(),
            how: Origin::Embedded,
            thumbnail: String::new(),
        })
        .collect()
}

/// An advert's own video, which plays before or beside the page's.
fn is_ad(url: &str) -> bool {
    const SERVERS: [&str; 10] = [
        "teads.tv", "doubleclick.net", "googlesyndication.com", "2mdn.net", "innovid.com",
        "adnxs.com", "smartadserver.com", "springserve.com", "flashtalking.com", "adform.net",
    ];
    let path = url.split(['?', '#']).next().unwrap_or(url).to_ascii_lowercase();
    SERVERS.contains(&owner(&path))
        || path.split(['/', '-', '_']).any(|w| matches!(w, "ads" | "advert" | "adverts" | "reklam" | "reklamlar" | "preroll" | "bumper"))
}

/// The words of a file name without those that only say which cut of the
/// video it is: its size, its codec, the screen it is meant for.
fn stem_words(url: &str) -> Vec<String> {
    let name = url.split(['?', '#']).next().unwrap_or(url).rsplit('/').next().unwrap_or("");
    let stem = name.rsplit_once('.').map_or(name, |(s, _)| s);
    let number = |w: &str| !w.is_empty() && w.bytes().all(|b| b.is_ascii_digit());
    stem.split(['-', '_', '.', '+'])
        .filter(|w| !w.is_empty())
        .filter(|w| {
            let w = w.to_ascii_lowercase();
            let size = w.strip_suffix("kbps").or(w.strip_suffix(['p', 'k'])).is_some_and(number)
                || w.split_once('x').is_some_and(|(a, b)| a.len() > 2 && number(a) && number(b));
            !size
                && !matches!(
                    w.as_str(),
                    "hls" | "dash" | "master" | "playlist" | "index" | "manifest" | "h264" | "264" | "h265" | "hevc"
                        | "av1" | "vp9" | "avc1" | "high" | "medium" | "low" | "sd" | "hd" | "fhd" | "uhd"
                        | "desktop" | "tablet" | "mobile"
                )
        })
        .map(String::from)
        .collect()
}

/// How good a cut is next to others of the same video: a playlist holds every
/// quality, then the biggest file.
fn cut_rank(url: &str) -> u32 {
    let path = url.split(['?', '#']).next().unwrap_or(url).to_ascii_lowercase();
    let name = path.rsplit('/').next().unwrap_or("");
    let mut rank: u32 = if path.ends_with(".m3u8") { 90_000 } else if path.ends_with(".mpd") { 80_000 } else { 10_000 };
    for w in name.split(['-', '_', '.', '+']) {
        rank += match w {
            "high" | "hd" | "desktop" => 900,
            "low" | "sd" | "mobile" => return rank.saturating_sub(5_000),
            // Plays on everything; AV1 doesn't.
            "h264" | "264" => 50,
            _ => {
                let size = w.strip_suffix('p').unwrap_or(w.rsplit_once('x').map_or("", |(_, h)| h));
                size.parse::<u32>().ok().filter(|n| (100..5000).contains(n)).unwrap_or(0)
            }
        };
    }
    if path.ends_with(".webm") { rank - 1 } else { rank }
}

/// The same video in several cuts is one row, its best cut.
fn one_each(urls: Vec<String>) -> Vec<String> {
    // A folder named after one video (it has a number in it) that holds a
    // playlist: the files beside it are that video's too.
    let homes: std::collections::HashSet<String> = urls
        .iter()
        .filter(|u| is_playlist(u) && !u.contains("preview"))
        .map(|u| dir_of(u).to_string())
        .filter(|d| d.trim_end_matches('/').rsplit('/').next().unwrap_or("").bytes().filter(u8::is_ascii_digit).count() >= 4)
        .collect();
    let mut out: Vec<(String, String)> = Vec::new();
    for u in urls {
        let dir = dir_of(&u);
        let sound = [".mp3", ".m4a"].iter().any(|e| u.split('?').next().unwrap_or(&u).ends_with(e));
        let key = if homes.contains(dir) { dir.to_string() } else { format!("{dir}{}{sound}", stem_words(&u).join("-").to_lowercase()) };
        match out.iter_mut().find(|(k, _)| *k == key) {
            Some((_, best)) => {
                let rank = |x: &str| cut_rank(x).saturating_sub(if x.contains("preview") { 50_000 } else { 0 });
                if rank(&u) > rank(best) {
                    *best = u;
                }
            }
            None => out.push((key, u)),
        }
    }
    out.into_iter().map(|(_, u)| u).collect()
}

/// A playlist or a whole file, not one of the thousand pieces a player
/// fetches while it plays.
fn is_direct_media(url: &str) -> bool {
    let path = url.split(['?', '#']).next().unwrap_or("").to_lowercase();
    [".m3u8", ".mpd", ".mp4", ".webm", ".mp3", ".m4a"]
        .iter()
        .any(|e| path.ends_with(e))
}

/// A byte range of a file a player streams piece by piece (YouTube's
/// `videoplayback`, `range=`/`bytestart=` requests): never a whole video.
fn is_piece(url: &str) -> bool {
    let lower = url.to_ascii_lowercase();
    let query = lower.split_once('?').map_or("", |(_, q)| q);
    lower.contains("/videoplayback")
        || query.split('&').any(|kv| kv.starts_with("range=") || kv.starts_with("bytestart="))
}

/// Every absolute media address written anywhere in a text: page source,
/// inline scripts, data attributes, a player's JSON config. JSON's escaped
/// slashes are undone first, which is how most configs write their URLs.
pub fn media_urls_in(text: &str) -> Vec<String> {
    let text = text
        .replace("\\/", "/")
        .replace("\\u002F", "/")
        .replace("\\u002f", "/")
        .replace("\\u0026", "&")
        .replace("&quot;", "\"")
        .replace("&#34;", "\"")
        .replace("&amp;", "&");
    let mut out = Vec::new();
    let mut seen = std::collections::HashSet::new();
    let mut rest = text.as_str();
    while let Some(at) = rest.find("http") {
        rest = &rest[at..];
        let end = rest
            .find(|c: char| c.is_whitespace() || "\"'<>\\`(){}[]|^".contains(c))
            .unwrap_or(rest.len());
        let url = rest[..end].trim_end_matches([',', ';', '.']);
        if (url.starts_with("http://") || url.starts_with("https://"))
            && is_direct_media(url)
            && !is_piece(url)
            && seen.insert(url.to_string())
        {
            out.push(url.to_string());
        }
        rest = &rest[end.max(4)..];
    }
    out
}

/// A response a tab received that is a whole video or a playlist: by its
/// address, or by its declared type when the address has no extension
/// (`/stream?id=…` served as an HLS playlist). Stream pieces are left out.
pub fn is_media_response(url: &str, content_type: &str) -> bool {
    if is_piece(url) {
        return false;
    }
    if is_direct_media(url) {
        return true;
    }
    let ct = content_type.to_ascii_lowercase();
    let path = url.split(['?', '#']).next().unwrap_or("").to_lowercase();
    let piece = ct.contains("mp2t")
        || ct.contains("iso.segment")
        || [".ts", ".m4s", ".aac", ".vtt", ".webvtt"].iter().any(|e| path.ends_with(e));
    ct.contains("mpegurl")
        || ct.contains("dash+xml")
        || ((ct.starts_with("video/") || ct.starts_with("audio/")) && !piece)
}

/// Whether a response is a stream's playlist rather than a whole file.
pub fn is_playlist_response(url: &str, content_type: &str) -> bool {
    let ct = content_type.to_ascii_lowercase();
    is_playlist(url) || ct.contains("mpegurl") || ct.contains("dash+xml")
}

/// Whether an HLS or DASH playlist is copy-protected (Widevine, PlayReady,
/// FairPlay). Plain AES-128 is not: its key is public and yt-dlp takes it.
pub fn is_locked_playlist(text: &str) -> bool {
    let t = text.to_ascii_lowercase();
    [
        "urn:mpeg:dash:mp4protection",
        "edef8ba9-79d6-4ace-a3c8-27dcd51d21ed",
        "9a04f079-9840-4286-ab92-e65be0885f95",
        "com.widevine",
        "com.microsoft.playready",
        "com.apple.streamingkeydelivery",
        "method=sample-aes",
    ]
    .iter()
    .any(|mark| t.contains(mark))
}

fn is_playlist(url: &str) -> bool {
    let path = url.split(['?', '#']).next().unwrap_or("").to_lowercase();
    path.ends_with(".m3u8") || path.ends_with(".mpd")
}

fn dir_of(url: &str) -> &str {
    let path = url.split(['?', '#']).next().unwrap_or(url);
    path.rfind('/').map_or(path, |i| &path[..=i])
}

/// Once a stream's playlist is found, its parts are noise: a master playlist
/// keeps its variant, audio and subtitle playlists and its segments in
/// folders under its own, so anything in a folder below a found playlist is
/// dropped. Playlists come first, since they are what a player was built on.
fn drop_parts(mut urls: Vec<String>) -> Vec<String> {
    let dirs: Vec<String> = urls
        .iter()
        .filter(|u| is_playlist(u))
        .map(|u| dir_of(u).to_string())
        .collect();
    urls.retain(|u| {
        let d = dir_of(u);
        !dirs.iter().any(|p| d.len() > p.len() && d.starts_with(p.as_str()))
    });
    urls.sort_by_key(|u| !is_playlist(u));
    urls
}

/// Every picture the page's HTML points at, in page order: `<img>` and
/// `<source>` (including lazy-load attributes and the largest `srcset` entry),
/// the social preview image, links straight to an image file, and CSS
/// `url(...)` backgrounds.
pub async fn images(page_url: &str) -> Result<Vec<String>, String> {
    let html = fetch_page(page_url).await?;
    images_in(&html, page_url)
}

/// The same, from HTML that is already in hand (an open tab's live page).
pub fn images_in(html: &str, page_url: &str) -> Result<Vec<String>, String> {
    let base = url_lite::Base::of(page_url)
        .ok_or_else(|| "That doesn't look like a web address.".to_string())?;
    Ok(harvest_images(html, &base))
}

fn harvest_images(html: &str, base: &url_lite::Base) -> Vec<String> {
    let mut seen = std::collections::HashSet::new();
    let mut out = Vec::new();
    let mut push = |raw: &str, strict: bool| {
        let Some(abs) = base.resolve(&decode_entities(raw)) else { return };
        if (!strict || has_image_ext(&abs)) && !is_junk_image(&abs) && seen.insert(abs.clone()) {
            out.push(abs);
        }
    };

    let mut rest = html;
    while let Some(at) = rest.find('<') {
        rest = &rest[at + 1..];
        let end = rest.find('>').unwrap_or(rest.len());
        let tag = &rest[..end];
        let name = tag.split(|c: char| c.is_whitespace() || c == '/').next().unwrap_or("");
        match name.to_ascii_lowercase().as_str() {
            "img" | "source" => {
                // A picture with a `srcset` is the same file in several sizes:
                // take the widest (the last entry, by convention) and skip the
                // smaller `src` that would list it a second time.
                let wide = ["srcset", "data-srcset"].iter().find_map(|a| {
                    let v = attr(tag, a)?;
                    v.split(',').last()?.split_whitespace().next().map(str::to_string)
                });
                match wide {
                    Some(w) => push(&w, false),
                    None => {
                        for a in ["src", "data-src", "data-original", "data-lazy-src"] {
                            if let Some(v) = attr(tag, a) {
                                push(&v, false);
                            }
                        }
                    }
                }
            }
            "meta" if tag.contains("image") => {
                if let Some(v) = attr(tag, "content") {
                    push(&v, false);
                }
            }
            "a" => {
                if let Some(v) = attr(tag, "href") {
                    push(&v, true);
                }
            }
            _ => {}
        }
        rest = &rest[end..];
    }

    let mut rest = html;
    while let Some(at) = rest.find("url(") {
        rest = &rest[at + 4..];
        let end = rest.find(')').unwrap_or(0);
        push(rest[..end].trim_matches(|c| c == '"' || c == '\'' || c == ' '), true);
    }
    out
}

/// The value of `name="..."` inside one tag.
fn attr(tag: &str, name: &str) -> Option<String> {
    let mut from = 0;
    while let Some(i) = tag[from..].find(name) {
        let at = from + i;
        from = at + name.len();
        let boundary = at == 0 || tag.as_bytes()[at - 1].is_ascii_whitespace();
        let after = tag[from..].trim_start();
        if boundary && after.starts_with('=') {
            let v = after[1..].trim_start();
            let q = v.chars().next()?;
            if q == '"' || q == '\'' {
                return v[1..].find(q).map(|e| v[1..1 + e].to_string());
            }
            return Some(v.split(|c: char| c.is_whitespace() || c == '>').next()?.to_string());
        }
    }
    None
}

fn has_image_ext(url: &str) -> bool {
    let path = url.split(['?', '#']).next().unwrap_or("").to_lowercase();
    [".jpg", ".jpeg", ".png", ".webp", ".gif", ".avif", ".bmp"]
        .iter()
        .any(|e| path.ends_with(e))
}

/// Icons and vectors: never what someone pasting a page wants.
fn is_junk_image(url: &str) -> bool {
    let path = url.split(['?', '#']).next().unwrap_or("").to_lowercase();
    path.ends_with(".svg") || path.ends_with(".ico") || path.starts_with("data:")
}

/// A cheap guess at whether a URL is worth keeping when the list has to be
/// cut down.
///
/// Only used for ordering, never to reject: yt-dlp remains the judge of what
/// is real. Getting this wrong costs a place in the queue, not a result.
fn looks_like_media(url: &str) -> bool {
    // Static assets are the things that crowd out real links on a big page.
    const ASSET_SUFFIXES: [&str; 12] = [
        ".css", ".js", ".png", ".jpg", ".jpeg", ".gif", ".svg", ".webp", ".ico",
        ".woff", ".woff2", ".ttf",
    ];
    let lower = url.to_ascii_lowercase();
    let path = lower.split(['?', '#']).next().unwrap_or(&lower);
    if ASSET_SUFFIXES.iter().any(|s| path.ends_with(s)) {
        return false;
    }

    // Shapes that show up in the URLs of media pages across many sites. Not a
    // site list — that would go stale the moment one changed.
    const HINTS: [&str; 10] = [
        "watch", "video", "embed", "/v/", "player", "episode", "clip", "media",
        "stream", "listen",
    ];
    HINTS.iter().any(|h| lower.contains(h))
}

/// Asks yt-dlp, in one process, which of these URLs it can actually fetch.
///
/// `--use-extractors default,-generic` is what makes this cheap: without it
/// every link would fall through to the generic extractor, which *downloads
/// the page* to look for embeds. With it, a URL that matches no known site is
/// rejected on its shape, before any request. Measured at three URLs: the two
/// unknown ones cost no network time at all.
///
/// `--ignore-errors` keeps one dead link from ending the batch, and `--print`
/// means only the ones that worked produce a line.
///
/// Split over a few yt-dlp processes at once: a link to a known site costs
/// 2–3 s to look up (measured on YouTube), so a page of 100 video links took
/// four minutes in one process and ran into the timeout, losing every row.
///
/// The links are dealt out like cards: the list has the likely videos first,
/// and cut into slices one process got every video while five got the fonts.
async fn probe_candidates(urls: &[String], report: Report) -> Vec<Found> {
    let handles: Vec<_> = deal(urls, 6)
        .into_iter()
        .map(|hand| tokio::spawn(probe_chunk(hand, report.clone())))
        .collect();
    let mut out = Vec::new();
    for handle in handles {
        out.extend(handle.await.unwrap_or_default());
    }
    out
}

fn deal(urls: &[String], hands: usize) -> Vec<Vec<String>> {
    (0..hands.min(urls.len()))
        .map(|i| urls.iter().skip(i).step_by(hands).cloned().collect())
        .collect()
}

async fn probe_chunk(urls: Vec<String>, report: Report) -> Vec<Found> {
    let dir = std::env::temp_dir();
    let list_path = dir.join(format!("yt2mp-scan-{}.txt", uuid::Uuid::new_v4()));

    if tokio::fs::write(&list_path, urls.iter().map(|u| crate::platform::door(u)).collect::<Vec<_>>().join("\n")).await.is_err() {
        return Vec::new();
    }

    // Tab-separated because titles routinely contain every other separator
    // worth choosing. NA is yt-dlp's own placeholder for a field a site did
    // not provide.
    let args = vec![
        "--flat-playlist".into(),
        "--ignore-errors".into(),
        "--no-warnings".into(),
        "--use-extractors".into(),
        "default,-generic".into(),
        // Keeps one channel or playlist link from expanding into hundreds of
        // rows that were never on the page being scanned.
        "--playlist-items".into(),
        ITEMS_PER_COLLECTION.into(),
        // A dead host must not hold the whole batch open; the default wait is
        // far longer than anything this feature can afford.
        "--socket-timeout".into(),
        "10".into(),
        "-a".into(),
        list_path.to_string_lossy().into_owned(),
        "--print".into(),
        "%(webpage_url)s\t%(title)s\t%(duration)s\t%(uploader)s\t%(extractor_key)s\t%(thumbnail,thumbnails.-1.url)s".into(),
        // --print writes in the console's code page on Windows otherwise,
        // and a Turkish title came out as "Ma� �zeti".
        "--encoding".into(),
        "utf-8".into(),
    ];

    // Measured: 2–3 s per link yt-dlp actually recognises, and rejections are
    // free. A chunk is a sixth of MAX_CANDIDATES, 20 links, so this leaves room
    // around its worst case.
    const DEEP_TIMEOUT: std::time::Duration = std::time::Duration::from_secs(120);

    let mut out = Vec::new();
    ytdlp::run_ytdlp_lines(args, crate::platform::Platform::Other, DEEP_TIMEOUT, |line| {
        if let Some(found) = parse_printed(line) {
            report(&found);
            out.push(found);
        }
    })
    .await;
    let _ = tokio::fs::remove_file(&list_path).await;
    out
}

/// One `--print` line into a result. Returns None for anything malformed
/// rather than guessing, since a half-parsed row would offer a download that
/// cannot work.
fn parse_printed(line: &str) -> Option<Found> {
    let mut parts = line.split('\t');
    let url = parts.next()?.trim();
    if !url.starts_with("http") {
        return None;
    }

    let title = parts.next().unwrap_or("").trim();
    let duration = parts.next().unwrap_or("").trim();
    let uploader = parts.next().unwrap_or("").trim();
    let site = parts.next().unwrap_or("").trim();
    let thumbnail = parts.next().unwrap_or("").trim();

    Some(Found {
        url: url.to_string(),
        title: clean_field(title).unwrap_or_else(|| "Untitled".to_string()),
        duration: duration.parse().unwrap_or(0.0),
        uploader: clean_field(uploader).unwrap_or_default(),
        site: clean_field(site).unwrap_or_default(),
        how: Origin::Linked,
        thumbnail: clean_field(thumbnail).unwrap_or_default(),
    })
}

/// yt-dlp prints the literal string "NA" for a field the site did not supply.
/// Showing that to someone is worse than showing nothing.
fn clean_field(raw: &str) -> Option<String> {
    let t = raw.trim();
    if t.is_empty() || t == "NA" || t == "None" {
        None
    } else {
        Some(t.to_string())
    }
}

/// Builds a result from yt-dlp's JSON, used by the quick pass.
fn found_from(value: &serde_json::Value, how: Origin) -> Option<Found> {
    let url = value
        .get("webpage_url")
        .or_else(|| value.get("url"))
        .and_then(|v| v.as_str())?;

    if !url.starts_with("http") {
        return None;
    }

    Some(Found {
        url: url.to_string(),
        title: value
            .get("title")
            .and_then(|v| v.as_str())
            .and_then(clean_field)
            .unwrap_or_else(|| "Untitled".to_string()),
        duration: value.get("duration").and_then(|v| v.as_f64()).unwrap_or(0.0),
        uploader: value
            .get("uploader")
            .or_else(|| value.get("channel"))
            .and_then(|v| v.as_str())
            .and_then(clean_field)
            .unwrap_or_default(),
        site: value
            .get("extractor_key")
            .and_then(|v| v.as_str())
            .and_then(clean_field)
            .unwrap_or_default(),
        how,
        thumbnail: ytdlp::best_thumbnail(value),
    })
}

/// Merges quick and deep results, keeping the first sighting of each URL.
///
/// Order matters: quick results come first because an embedded player is the
/// thing the page was built around, while a link in the body might be a
/// footer. Beyond that the harvest order is preserved, which follows the page.
pub fn merge(quick: Vec<Found>, deep: Vec<Found>) -> Vec<Found> {
    let mut seen = BTreeSet::new();
    let mut out = Vec::new();

    for item in quick.into_iter().chain(deep) {
        // The same video linked with www, a share tag, a start time or a slash
        // at the end is one row. The interface folds the passes together the
        // same way (links.ts, `sameVideo`).
        let bare = item.url.split('#').next().unwrap_or_default();
        let key = bare
            .split_once('?')
            .map_or(bare, |(path, query)| if query.starts_with("utm_") || query.starts_with("si=") { path } else { bare })
            .replacen("://www.", "://", 1)
            .trim_end_matches('/')
            .to_string();
        if seen.insert(key) {
            out.push(item);
        }
    }

    out
}

#[cfg(test)]
mod tests {
    use super::{harvest_images, is_direct_media, is_locked_playlist, url_lite};

    #[test]
    fn tells_copy_protection_from_plain_encryption() {
        assert!(is_locked_playlist(
            r#"<ContentProtection schemeIdUri="urn:uuid:EDEF8BA9-79D6-4ACE-A3C8-27DCD51D21ED"/>"#
        ));
        assert!(is_locked_playlist(
            "#EXT-X-KEY:METHOD=SAMPLE-AES,KEYFORMAT=\"com.apple.streamingkeydelivery\""
        ));
        // Ordinary HLS encryption downloads fine and must not be refused.
        assert!(!is_locked_playlist("#EXT-X-KEY:METHOD=AES-128,URI=\"key.bin\""));
        assert!(!is_locked_playlist("#EXTM3U\n#EXT-X-STREAM-INF:BANDWIDTH=1\nlow.m3u8"));
    }

    #[test]
    fn finds_images_in_img_srcset_meta_and_css() {
        let html = r#"<meta property="og:image" content="/og.jpg">
            <img src="a.png" srcset="a-1x.png 1x, a-2x.png 2x"><img data-src='//cdn.x/b'>
            <a href="/c.WEBP">c</a><a href="/page">p</a><img src="/logo.svg">
            <div style="background:url('/d.jpg')"></div>"#;
        let base = url_lite::Base::of("https://ex.com/dir/p.html").unwrap();
        let got = harvest_images(html, &base);
        assert_eq!(
            got,
            [
                "https://ex.com/og.jpg",
                "https://ex.com/dir/a-2x.png",
                "https://cdn.x/b",
                "https://ex.com/c.WEBP",
                "https://ex.com/d.jpg",
            ]
        );
    }

    #[test]
    fn live_scan_keeps_playlists_and_files_not_segments() {
        assert!(is_direct_media("https://c.example/v/master.m3u8?token=a"));
        assert!(is_direct_media("https://c.example/lesson.MP4"));
        assert!(!is_direct_media("https://c.example/v/seg-12.ts"));
        assert!(!is_direct_media("https://c.example/v/init.m4s"));
    }

    use super::*;

    fn base() -> url_lite::Base {
        url_lite::Base::of("https://example.com/docs/page.html").unwrap()
    }

    #[test]
    fn absolute_links_survive_unchanged() {
        let got = base().resolve("https://youtube.com/watch?v=x");
        assert_eq!(got.as_deref(), Some("https://youtube.com/watch?v=x"));
    }

    #[test]
    fn root_relative_links_attach_to_the_host() {
        assert_eq!(
            base().resolve("/videos/1").as_deref(),
            Some("https://example.com/videos/1")
        );
    }

    #[test]
    fn path_relative_links_attach_to_the_directory() {
        assert_eq!(
            base().resolve("clip.html").as_deref(),
            Some("https://example.com/docs/clip.html")
        );
    }

    #[test]
    fn protocol_relative_links_inherit_the_scheme() {
        assert_eq!(
            base().resolve("//cdn.example.com/v").as_deref(),
            Some("https://cdn.example.com/v")
        );
    }

    #[test]
    fn non_page_schemes_are_dropped() {
        for raw in ["mailto:a@b.com", "javascript:void(0)", "#top", ""] {
            assert_eq!(base().resolve(raw), None, "should have dropped {raw}");
        }
    }

    #[test]
    fn a_found_stream_hides_its_own_parts() {
        let m = "https://s.example/HLS/EP%202/v2/master.m3u8";
        let got = drop_parts(vec![
            "https://s.example/HLS/EP%202/v2/video/1080p/index.m3u8".into(),
            "https://s.example/HLS/EP%202/v2/audio/jp/index.m3u8".into(),
            "https://other.example/clip.mp4".into(),
            m.into(),
        ]);
        assert_eq!(got, vec![m.to_string(), "https://other.example/clip.mp4".to_string()]);
    }

    #[test]
    fn cuts_of_one_video_are_one_row() {
        let got = |list: &[&str]| one_each(list.iter().map(|u| u.to_string()).collect());
        let steam = "https://v.example/1091500/512/7ddc/1792676918/";
        assert_eq!(
            got(&[&format!("{steam}dash_av1.mpd?t=1"), &format!("{steam}dash_h264.mpd?t=1"), &format!("{steam}hls_264_master.m3u8?t=1")]),
            [format!("{steam}hls_264_master.m3u8?t=1")]
        );
        assert_eq!(
            got(&["https://t.example/v/Promo-V15-Mobile.mp4", "https://t.example/v/Promo-V15-Desktop.mp4", "https://t.example/v/Card-Desktop.mp4"]),
            ["https://t.example/v/Promo-V15-Desktop.mp4", "https://t.example/v/Card-Desktop.mp4"]
        );
        assert_eq!(
            got(&["https://i.example/vi1586278169/hls-preview-7f88.m3u8", "https://i.example/vi1586278169/hls-161-master.m3u8", "https://i.example/vi1586278169/143-260-161.mp4"]),
            ["https://i.example/vi1586278169/hls-161-master.m3u8"]
        );
        // Numbered lessons in one folder are different videos.
        assert_eq!(got(&["https://c.example/hls/lesson-1.m3u8", "https://c.example/hls/lesson-2.m3u8", "https://c.example/hls/a.mp3", "https://c.example/hls/a.mp4"]).len(), 4);
    }

    #[test]
    fn follow_us_links_are_not_videos() {
        for u in ["https://www.tiktok.com/@mixkit.co", "https://www.youtube.com/@dwturkce/", "https://www.youtube.com/channel/UC1", "https://x.com/ntv?s=20"] {
            assert!(is_profile(u), "{u}");
        }
        for u in ["https://www.tiktok.com/@a/video/7", "https://www.youtube.com/watch?v=1", "https://www.instagram.com/reel/abc/", "https://vimeo.com/76979871", "https://a.com/@b", "https://x.com/"] {
            assert!(!is_profile(u), "{u}");
        }
    }

    #[test]
    fn adverts_are_left_out() {
        assert!(is_ad("https://s8t.teads.tv/creative-1/x.mp4"));
        assert!(is_ad("https://vod.example.net/ciner-reklam/2026/a.mp4"));
        assert!(!is_ad("https://vod.example.net/uploads/roads/a.mp4"));
    }

    #[test]
    fn a_news_page_gives_its_one_video_with_name_picture_and_length() {
        let html = "<title>Site</title><script type=\"application/ld+json\">{\"@graph\":[{\"@type\":\"VideoObject\",\"name\":\"Kaza \nanı\",\"thumbnailUrl\":[\"https://n.example/a.jpg\"],\"duration\":\"PT1M5S\",\"contentUrl\":\"https://n.example/v/77.mp4\"}]}</script>";
        let got = main_video(html, "https://n.example/p").unwrap();
        assert_eq!((got.title.as_str(), got.duration, got.thumbnail.as_str()), ("Kaza  anı", 65.0, "https://n.example/a.jpg"));
        assert_eq!(got.url, "https://n.example/v/77.mp4");
        assert!(main_video("<title>No video</title>", "").is_none());
        // The page named as its own file: the stream in its script is it.
        let html = html.replace("v/77.mp4", "p") + r#"<script>x("https://p.example/smil:6b32_smil.smil/playlist.m3u8?st=I_\u0026e=17")</script>"#;
        let got = main_video(&html, "https://n.example/p/").unwrap();
        assert_eq!((got.url.as_str(), got.duration), ("https://p.example/smil:6b32_smil.smil/playlist.m3u8?st=I_&e=17", 65.0));
    }

    #[test]
    fn only_a_sites_own_video_pages_are_followed() {
        let links: Vec<String> = ["https://www.n.example/video", "https://www.n.example/a/video-binanin-devrilme-ani-1757655", "https://other.test/video/123456", "https://www.n.example/iletisim-ve-kunye-sayfasi"].map(String::from).into();
        assert_eq!(same_site_videos(&links, "https://www.n.example/video/"), [links[1].clone()]);
    }

    #[test]
    fn media_addresses_are_found_in_any_text() {
        let text = r#"<div data-cfg="{&quot;file&quot;:&quot;https://c.example/a/master.m3u8?t=1&amp;x=2&quot;}"></div>
            <script>player({"src":"https:\/\/c.example\/b\/clip.mp4","poster":"https://c.example/p.jpg"});
            var s = 'https://c.example/c/song.mp3'; // https://c.example/videoplayback/x.mp4?range=0-100
            see https://c.example/d/talk.webm, and https://c.example/page.html</script>"#;
        assert_eq!(
            media_urls_in(text),
            vec![
                "https://c.example/a/master.m3u8?t=1&x=2",
                "https://c.example/b/clip.mp4",
                "https://c.example/c/song.mp3",
                "https://c.example/d/talk.webm",
            ]
        );
    }

    #[test]
    fn declared_embeds_are_harvested_but_only_as_absolute_addresses() {
        let html = r#"<meta property="og:video" content="https://player.vimeo.com/video/1">
            <meta name="description" content="Watch this now">
            <script type="application/ld+json">{"embedUrl":"https:\/\/www.youtube.com\/embed\/abc"}</script>"#;
        let got = harvest_links(html, &base());
        assert!(got.contains(&"https://player.vimeo.com/video/1".to_string()));
        assert!(got.contains(&"https://www.youtube.com/embed/abc".to_string()));
        assert!(!got.iter().any(|u| u.contains("Watch")));
    }

    #[test]
    fn the_page_title_names_its_direct_files() {
        assert_eq!(title_of("<html><TITLE>Ep 2 &amp; more</TITLE>"), "Ep 2 & more");
        assert_eq!(title_of("<p>no title</p>"), "Untitled");
    }

    #[test]
    fn network_responses_are_judged_by_type_when_the_address_says_nothing() {
        assert!(!is_media_response("https://r1.googlevideo.com/videoplayback?id=1", "video/mp4"));
        assert!(!is_media_response("https://a.example/v.mp4?bytestart=0&byteend=9", "video/mp4"));
        assert!(is_media_response("https://a.example/s?id=1", "application/vnd.apple.mpegurl"));
        assert!(is_media_response("https://a.example/get?id=1", "video/mp4"));
        assert!(is_media_response("https://a.example/v/master.m3u8", ""));
        assert!(!is_media_response("https://a.example/seg-1.ts", "video/mp2t"));
        assert!(!is_media_response("https://a.example/seg-1.m4s", "video/mp4"));
        assert!(!is_media_response("https://a.example/app.js", "text/javascript"));
    }

    #[test]
    fn harvest_finds_both_hrefs_and_iframe_sources() {
        // The iframe case is the one that matters: embeds live in src, and a
        // harvester that only read href would miss exactly what this feature
        // is for.
        let html = r#"
            <a href="/watch/1">one</a>
            <iframe src="https://www.youtube.com/embed/abc"></iframe>
            <a href='https://vimeo.com/123'>three</a>
        "#;
        let links = harvest_links(html, &base());

        assert!(links.iter().any(|l| l == "https://example.com/watch/1"));
        assert!(links.iter().any(|l| l == "https://www.youtube.com/embed/abc"));
        assert!(links.iter().any(|l| l == "https://vimeo.com/123"));
    }

    #[test]
    fn the_same_link_twice_is_collected_once() {
        let html = r#"<a href="/a">x</a><a href="/a">y</a>"#;
        let links = harvest_links(html, &base());
        assert_eq!(links.iter().filter(|l| l.ends_with("/a")).count(), 1);
    }

    #[test]
    fn printed_lines_become_results() {
        let got = parse_printed("https://youtu.be/x\tA Title\t212\tSomebody\tYoutube").unwrap();
        assert_eq!(got.url, "https://youtu.be/x");
        assert_eq!(got.title, "A Title");
        assert_eq!(got.duration, 212.0);
        assert_eq!(got.uploader, "Somebody");
        assert_eq!(got.site, "Youtube");
    }

    #[test]
    fn yt_dlps_na_placeholder_never_reaches_the_user() {
        let got = parse_printed("https://youtu.be/x\tA Title\tNA\tNA\tYoutube").unwrap();
        assert_eq!(got.duration, 0.0);
        assert_eq!(got.uploader, "");
    }

    #[test]
    fn malformed_lines_are_skipped_rather_than_guessed() {
        assert!(parse_printed("not-a-url\tTitle\t1\tx\ty").is_none());
        assert!(parse_printed("").is_none());
    }

    #[test]
    fn escaped_ampersands_are_decoded_before_the_url_is_used() {
        // A well-formed page writes this link exactly this way, so this is the
        // normal case rather than a malformed one.
        let html = r#"<a href="https://site.com/watch?v=x&amp;t=90">x</a>"#;
        let links = harvest_links(html, &base());
        assert!(links.iter().any(|l| l == "https://site.com/watch?v=x&t=90"));
    }

    #[test]
    fn json_only_listings_still_yield_links() {
        // Measured: a YouTube channel page carries no href for its videos at
        // all — they exist only in the embedded JSON.
        let html = r#"{"videoId":"dQw4w9WgXcQ","other":1}"#;
        let links = harvest_links(html, &base());
        assert!(links
            .iter()
            .any(|l| l == "https://www.youtube.com/watch?v=dQw4w9WgXcQ"));
    }

    #[test]
    fn a_value_that_is_not_an_id_never_becomes_a_link() {
        let html = r#"{"videoId":"short"}{"videoId":"way-too-long-to-be-real"}"#;
        assert!(find_all_video_ids(html).is_empty());
    }

    #[test]
    fn assets_rank_below_probable_media_links() {
        assert!(looks_like_media("https://s.com/watch?v=1"));
        assert!(looks_like_media("https://s.com/embed/abc"));
        assert!(!looks_like_media("https://s.com/app.js"));
        assert!(!looks_like_media("https://s.com/logo.png"));
        // The query string must not make an asset look like a video.
        assert!(!looks_like_media("https://s.com/main.css?v=watch"));
    }

    #[test]
    fn merge_prefers_the_embedded_sighting_and_drops_repeats() {
        let one = Found {
            url: "https://youtu.be/x".into(),
            title: "Embedded".into(),
            duration: 1.0,
            uploader: String::new(),
            site: "Youtube".into(),
            how: Origin::Embedded,
            thumbnail: String::new(),
        };
        let two = Found {
            url: "https://www.youtu.be/x/?si=share#top".into(),
            title: "Linked".into(),
            how: Origin::Linked,
            thumbnail: String::new(),
            ..one.clone()
        };

        let merged = merge(vec![one], vec![two]);
        assert_eq!(merged.len(), 1);
        assert_eq!(merged[0].how, Origin::Embedded);
    }
}

#[cfg(test)]
#[test]
fn links_are_dealt_out_evenly() {
    let urls: Vec<String> = (0..5).map(|n| n.to_string()).collect();
    assert_eq!(deal(&urls, 2), [vec!["0", "2", "4"], vec!["1", "3"]]);
    assert_eq!(deal(&urls[..1], 6), [vec!["0"]]);
    assert!(deal(&[], 6).is_empty());
}

/// Exercised by `cargo test -- --ignored --nocapture`, not in the normal run:
/// these go out to the live internet, so they belong to a person checking the
/// feature by hand rather than to CI, which must not fail because a site was
/// slow or a page changed.
#[cfg(test)]
mod live {
    use super::*;

    #[tokio::test]
    #[ignore = "hits the network"]
    async fn a_page_of_videos_yields_its_videos() {
        let t = std::time::Instant::now();
        let first = std::sync::Arc::new(std::sync::OnceLock::new());
        let seen = first.clone();
        let found = deep("https://www.youtube.com/@RickAstleyYT/videos", std::sync::Arc::new(move |_| {
            let _ = seen.set(t.elapsed());
        }))
            .await
            .expect("the scan should not error");

        println!("first after {:?}, {} item(s) after {:?}", first.get(), found.len(), t.elapsed());
        for f in found.iter().take(10) {
            println!("  {} [{}s] {}", f.title, f.duration, f.url);
        }

        assert!(
            !found.is_empty(),
            "a channel's video page should yield videos"
        );
    }

    #[tokio::test]
    #[ignore = "hits the network"]
    async fn a_page_with_no_media_says_so_rather_than_failing() {
        let found = deep("https://example.com/", std::sync::Arc::new(|_| {})).await.expect("not an error");
        println!("example.com yielded {} item(s)", found.len());
        assert!(found.is_empty());
    }
}
