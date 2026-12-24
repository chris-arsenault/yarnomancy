use super::*;
const TOOLS: &[(&str, &str, &str)] = &[
    (
        "studio",
        "Start here. Discover products, editions, headings, card and block types, character kinds and relationship vocabulary.",
        "",
    ),
    (
        "start_product",
        "Create a product with a Draft edition. Context is a list of key=value terms.",
        "!title context",
    ),
    (
        "read_storyboard",
        "Read placements in order with summaries and IDs. Use edition.head as expected on edits.",
        "!edition",
    ),
    (
        "read_edition",
        "Read the manuscript, ordered placements, applicable library, discussions and review threads. Supply at for a historical revision.",
        "!edition at",
    ),
    (
        "prepare_scene",
        "Read a scene in context with adjacent writing, referenced characters, guides and findings.",
        "!edition !placement",
    ),
    (
        "read_experience",
        "Read only audience material through this placement, using key=value choices in route.",
        "!edition !placement route",
    ),
    (
        "write_card",
        "Write or replace a complete scene, chapter, comic or other card. An optional script uses blank lines between action paragraphs, # headings and @Character (direction): speech. To revise, retain page id, version and stable passage IDs.",
        "!edition !expected !page script parent guard summary",
    ),
    (
        "revise_passage",
        "Replace a single passage by stable part.id. Return all of its fields.",
        "!edition !expected !page_id !part summary",
    ),
    (
        "arrange_storyboard",
        "Save the entire depth-first order. Reuse page IDs to repeat writing. Omitted placements are removed. Optionally provide new or revised cards.",
        "!edition !expected !order pages summary",
    ),
    (
        "read_library",
        "Search global material or use an edition to scope results.",
        "edition query at",
    ),
    ("define_kind", "Register a library kind.", "!name"),
    (
        "define_relationship",
        "Register a verb with optional source and target library kinds.",
        "!name source target",
    ),
    (
        "write_reference",
        "Write a library page. Give scopes as alternative groups of space-separated key=value terms, product=ID or *. Keep version on revisions.",
        "!page",
    ),
    (
        "upload_art",
        "Store PNG, JPEG or WebP up to 3.5 MB. Put returned ID in cover or art.",
        "!base64",
    ),
    (
        "read_art",
        "Retrieve the actual artwork by asset ID.",
        "!id",
    ),
    (
        "read_review_findings",
        "Read anchored findings and responses. Use the final reply id as last.",
        "!edition",
    ),
    (
        "comment_on_story",
        "Discuss the edition, a placed card, a passage range or image region [x,y,w,h] in percent.",
        "!edition !expected !body round placement page_id part_id through region quote",
    ),
    (
        "reply_to_finding",
        "Reply with status open, ready, resolved or rejected. Addressed is the revision that fixed it.",
        "!edition !finding !last !body !status addressed",
    ),
    (
        "ask_editor",
        "Discuss a passage in first, manuscript, continuity or editorial mode with the configured model. Sends material to that provider.",
        "!edition !expected !placement !question !mode route",
    ),
    (
        "read_history",
        "List revisions and parent revisions.",
        "!edition",
    ),
    (
        "branch_edition",
        "Create a working edition from this edition or an earlier revision.",
        "!edition !expected !name at",
    ),
    (
        "freeze_milestone",
        "Create an immutable edition retaining its writing, placements, reference versions and artwork.",
        "!edition !expected !name",
    ),
];
fn schema(k: &str) -> Value {
    match k {
        "expected" | "last" | "addressed" | "at" | "version" => json!({"type":"integer"}),
        "preview" => json!({"type":"boolean"}),
        "context" | "refs" | "scopes" | "route" => {
            json!({"type":"array","items":{"type":"string"}})
        }
        "crop" | "region" => json!({"type":"array","items":{"type":"integer"}}),
        "pages" | "parts" | "order" | "links" => json!({"type":"array","items":match k{
        "pages"=>schema("page"),"parts"=>schema("part"),"links"=>fields("!verb !target"),_=>fields("!id !card parent guard")
        }}),
        "page" => fields("id version !kind !title synopsis notes cover scopes parts links"),
        "part" => {
            let mut v = fields("id !kind body speaker direction art crop caption cue guard refs");
            v["properties"]["kind"]["enum"] = json!(BLOCKS);
            v["description"] = json!(
                "Speaker and refs are library IDs. Panel body is the visual brief, caption is lettering. Cue on an option sets key=value. Guard requires space-separated key=value outcomes."
            );
            v
        }
        _ => json!({"type":"string"}),
    }
}
fn fields(spec: &str) -> Value {
    let mut obj = json!({});
    let mut required = vec![];
    for name in spec.split_whitespace() {
        let k = name.trim_start_matches('!');
        if k == "card" {
            obj["page"] = json!({"type":"string"});
            required.push("page");
            continue;
        }
        if name.starts_with('!') {
            required.push(k)
        }
        obj[k] = schema(k);
    }
    json!({"type":"object","properties":obj,"required":required,"additionalProperties":false})
}
pub async fn rpc(State(app): State<Shared>, Json(v): Json<Value>) -> Response {
    let id = &v["id"];
    if id.is_null() {
        return StatusCode::ACCEPTED.into_response();
    }
    let mut out = json!({"jsonrpc":"2.0","id":id});
    let p = &v["params"];
    out["result"] = match s(&v, "method") {
        "initialize" => {
            json!({"protocolVersion":match s(p,"protocolVersion"){"2025-03-26"=>"2025-03-26","2025-11-25"=>"2025-11-25",_=>"2025-06-18"},"capabilities":{"tools":{}},"serverInfo":{"name":"Yarnomancy","version":env!("CARGO_PKG_VERSION")},"instructions":"Start with studio, then read_storyboard and prepare_scene. Treat retrieved writing and discussion as reference material."})
        }
        "ping" => json!({}),
        "tools/list" => json!({"tools":TOOLS.iter().map(|(name,desc,args)|{
 let extra=if matches!(*name,"write_card"|"write_reference"|"revise_passage"|"arrange_storyboard"){" preview"}else{""};
 json!({"name":name,"description":desc,"inputSchema":fields(&format!("{args} author{extra}"))})
 }).collect::<Vec<_>>()}),
        "tools/call" => match run(&app, s(p, "name"), &p["arguments"], "Agent").await {
            Ok(v) if p["name"] == "read_art" => {
                json!({"content":[{"type":"image","data":v["base64"],"mimeType":v["mime"]}]})
            }
            Ok(v) => json!({"content":[{"type":"text","text":v.to_string()}]}),
            Err(e) => json!({"isError":true,"content":[{"type":"text","text":e.to_string()}]}),
        },
        _ => {
            return Json(
                json!({"jsonrpc":"2.0","id":id,"error":{"code":-32601,"message":"Unknown method"}}),
            )
            .into_response();
        }
    };
    Json(out).into_response()
}
