//! AI search: a description in, the video it means out.
//!
//! The model alone is a poor search engine: asked for one query it guesses,
//! and the first hit for a wrong guess is a wrong video. So it only does what
//! it is good at, twice: it says what to look for, this machine looks (on
//! YouTube, several searches at once), and it then chooses among real results
//! with their channels, lengths and views in front of it. Measured on 16
//! descriptions: 12 right the old way, 14 to 15 this way.
//!
//! Every step has a way on without the one before it: no plan means the
//! person's own words are searched, no choice means the first result.

use crate::{groq, spotify};
use serde::Serialize;
use serde_json::{json, Value};

/// One YouTube search result.
#[derive(Debug, Clone, PartialEq, Serialize)]
pub struct Hit {
    pub id: String,
    pub title: String,
    pub channel: String,
    /// Seconds; 0 for a live stream.
    pub duration: f64,
    /// As YouTube writes it: "78M views".
    #[serde(skip)]
    pub views: String,
}

impl Hit {
    pub fn url(&self) -> String {
        format!("https://www.youtube.com/watch?v={}", self.id)
    }

    fn line(&self) -> String {
        let long = self.duration as u64;
        let cut = |s: &str, n| s.chars().take(n).collect::<String>();
        format!("{} | {} | {}:{:02} | {}", cut(&self.title, 120), cut(&self.channel, 50), long / 60, long % 60, self.views)
    }
}

/// How many results the model chooses from.
const CHOICES: usize = 14;

/// The videos a description means, likeliest first; at most three.
pub async fn find(words: &str) -> Result<Vec<Hit>, String> {
    let plan = groq::plan_search(words).await.unwrap_or_default();
    let mut queries: Vec<String> = Vec::new();
    for q in plan.queries.into_iter().take(2).chain([words.to_string()]) {
        if !q.trim().is_empty() && !queries.iter().any(|x| x.eq_ignore_ascii_case(&q)) {
            queries.push(q);
        }
    }
    let asked: Vec<_> = queries.into_iter().map(|q| tokio::spawn(async move { youtube(&q).await })).collect();
    let (mut lists, mut trouble) = (Vec::new(), None);
    for a in asked {
        match a.await {
            Ok(Ok(list)) => lists.push(list),
            Ok(Err(e)) => trouble = Some(e),
            Err(_) => {}
        }
    }
    let hits = deal(lists);
    if hits.is_empty() {
        return Err(trouble.unwrap_or_else(|| "No results found for that search.".into()));
    }
    let lines: Vec<String> = hits.iter().map(Hit::line).collect();
    let picked = groq::pick_result(words, &plan.guess, &lines).await.unwrap_or_default();
    Ok(in_order(hits, &picked))
}

/// The first of every list, then the second of every list, each video once.
fn deal(lists: Vec<Vec<Hit>>) -> Vec<Hit> {
    let mut out: Vec<Hit> = Vec::new();
    for i in 0..lists.iter().map(Vec::len).max().unwrap_or(0) {
        for hit in lists.iter().filter_map(|l| l.get(i)) {
            if !out.iter().any(|o| o.id == hit.id) {
                out.push(hit.clone());
            }
        }
    }
    out.truncate(CHOICES);
    out
}

/// The picked ones (0-based) first, filled up to three from the top.
fn in_order(hits: Vec<Hit>, picked: &[usize]) -> Vec<Hit> {
    let mut order: Vec<usize> = Vec::new();
    for i in picked.iter().copied().chain(0..hits.len()) {
        if i < hits.len() && !order.contains(&i) {
            order.push(i);
        }
    }
    order.into_iter().take(3).map(|i| hits[i].clone()).collect()
}

/// YouTube's own search, videos only. Asked directly: starting yt-dlp for it
/// took three times as long.
async fn youtube(query: &str) -> Result<Vec<Hit>, String> {
    let body = json!({
        "context": { "client": { "clientName": "WEB", "clientVersion": "2.20261201.00.00", "hl": "en" } },
        "query": query,
        // The "Videos" filter.
        "params": "EgIQAQ=="
    });
    let value: Value = spotify::client()?
        .post("https://www.youtube.com/youtubei/v1/search?prettyPrint=false")
        .json(&body)
        .send()
        .await
        .and_then(|r| r.error_for_status())
        .map_err(|_| "Couldn't reach YouTube. Check your connection.".to_string())?
        .json()
        .await
        .map_err(|e| e.to_string())?;
    let mut out = Vec::new();
    collect(&value, &mut out);
    out.truncate(8);
    Ok(out)
}

fn collect(v: &Value, out: &mut Vec<Hit>) {
    match v {
        Value::Array(a) => a.iter().for_each(|x| collect(x, out)),
        Value::Object(o) => {
            if let Some(hit) = o.get("videoRenderer").and_then(hit_from) {
                out.push(hit);
            }
            o.values().for_each(|x| collect(x, out));
        }
        _ => {}
    }
}

fn hit_from(v: &Value) -> Option<Hit> {
    let runs = |key: &str| v[key]["runs"].as_array().map(|r| r.iter().filter_map(|x| x["text"].as_str()).collect::<String>());
    Some(Hit {
        id: v["videoId"].as_str()?.to_string(),
        title: runs("title")?,
        channel: runs("ownerText").unwrap_or_default(),
        duration: v["lengthText"]["simpleText"].as_str().and_then(spotify::parse_clock).unwrap_or(0.0),
        views: v["shortViewCountText"]["simpleText"].as_str().unwrap_or("").to_string(),
    })
}

#[cfg(test)]
mod tests {
    use super::*;

    fn hit(id: &str) -> Hit {
        Hit { id: id.into(), title: id.into(), channel: String::new(), duration: 0.0, views: String::new() }
    }

    #[test]
    fn a_result_is_read() {
        let v = json!({"contents": [{"videoRenderer": {
            "videoId": "Fpu5a0Bl8eY",
            "title": {"runs": [{"text": "99 "}, {"text": "Luftballons"}]},
            "ownerText": {"runs": [{"text": "NENA"}]},
            "lengthText": {"simpleText": "3:55"},
            "shortViewCountText": {"simpleText": "78M views"}
        }}, {"videoRenderer": {"videoId": "x"}}]});
        let mut out = Vec::new();
        collect(&v, &mut out);
        assert_eq!(out.len(), 1);
        assert_eq!(out[0].line(), "99 Luftballons | NENA | 3:55 | 78M views");
    }

    #[test]
    fn searches_are_mixed_and_the_choice_comes_first() {
        let all = deal(vec![vec![hit("a"), hit("b")], vec![hit("b"), hit("c"), hit("d")]]);
        let ids = |l: &[Hit]| l.iter().map(|h| h.id.clone()).collect::<Vec<_>>();
        assert_eq!(ids(&all), ["a", "b", "c", "d"]);
        assert_eq!(ids(&in_order(all.clone(), &[2, 9])), ["c", "a", "b"]);
        assert_eq!(ids(&in_order(all, &[])), ["a", "b", "c"]);
    }
}
