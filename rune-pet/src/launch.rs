//! Opens a program of his Start menu or a site he named, straight through Windows.

use windows::Win32::System::Com::{COINIT_APARTMENTTHREADED, CoInitializeEx, CoTaskMemFree};
use windows::Win32::UI::Shell::{BHID_EnumItems, FOLDERID_AppsFolder, IEnumShellItems, IShellItem, KF_FLAG_DEFAULT, SHGetKnownFolderItem, SIGDN, SIGDN_NORMALDISPLAY, SIGDN_PARENTRELATIVEPARSING, ShellExecuteW};
use windows::Win32::UI::WindowsAndMessaging::SW_SHOWNORMAL;
use windows::core::{HSTRING, PCWSTR, Result, w};

use crate::{companion, protocol};

#[derive(Clone, Debug, PartialEq, Eq)]
pub enum Launch {
    /// As the Start menu names it, or close to it.
    Program(String),
    /// Only the address of a site, with no path: nothing of his can leave in it.
    Site(String),
}

/// Obeys away from the frame and tells the brain whether it opened.
pub fn obey(id: u64, what: Launch) {
    let _ = std::thread::Builder::new().name("launch".into()).spawn(move || {
        // SAFETY: the first COM call of a thread of its own.
        let _ = unsafe { CoInitializeEx(None, COINIT_APARTMENTTHREADED) };
        let ok = match what {
            Launch::Program(name) => find(&name).is_some_and(|(_, id)| open(&format!(r"shell:AppsFolder\{id}"))),
            Launch::Site(host) => is_host(&host) && open(&format!("https://{host}/")),
        };
        companion::send(protocol::did_line(id, ok));
    });
}

fn is_host(host: &str) -> bool {
    host.len() <= 80 && host.contains('.') && !host.starts_with('.') && !host.ends_with('.') && host.chars().all(|c| c.is_ascii_alphanumeric() || c == '.' || c == '-')
}

fn open(target: &str) -> bool {
    // SAFETY: both strings live through the call; above 32 is how this function says yes.
    unsafe { ShellExecuteW(None, w!("open"), &HSTRING::from(target), PCWSTR::null(), PCWSTR::null(), SW_SHOWNORMAL).0 as isize > 32 }
}

/// Everything the Start menu can open: the name he reads and the one Windows opens.
fn programs() -> Result<Vec<(String, String)>> {
    let named = |item: &IShellItem, kind: SIGDN| -> Result<String> {
        // SAFETY: Windows gives the text away; it is copied and then freed.
        unsafe {
            let text = item.GetDisplayName(kind)?;
            let copy = text.to_string().unwrap_or_default();
            CoTaskMemFree(Some(text.0.cast()));
            Ok(copy)
        }
    };
    let mut all = Vec::new();
    // SAFETY: plain COM calls; the interfaces release themselves.
    unsafe {
        let folder: IShellItem = SHGetKnownFolderItem(&FOLDERID_AppsFolder, KF_FLAG_DEFAULT, None)?;
        let items: IEnumShellItems = folder.BindToHandler(None, &BHID_EnumItems)?;
        loop {
            let mut one = [None];
            let mut got = 0;
            if items.Next(&mut one, Some(&mut got)).is_err() || got == 0 {
                break;
            }
            if let Some(item) = &one[0]
                && let (Ok(name), Ok(id)) = (named(item, SIGDN_NORMALDISPLAY), named(item, SIGDN_PARENTRELATIVEPARSING))
            {
                all.push((name, id));
            }
        }
    }
    Ok(all)
}

/// Windows names its own programs in its language, not always in his.
const SAME: [[&str; 2]; 6] = [
    ["configurações", "settings"],
    ["explorador de arquivos", "file explorer"],
    ["calculadora", "calculator"],
    ["bloco de notas", "notepad"],
    ["gerenciador de tarefas", "task manager"],
    ["painel de controle", "control panel"],
];

fn find(wanted: &str) -> Option<(String, String)> {
    let all = programs().ok()?;
    let like = |wanted: &str| all.iter().filter_map(|p| Some((likeness(&p.0, wanted)?, p.0.len(), p))).min_by_key(|(rank, len, _)| (*rank, *len)).map(|(_, _, p)| p.clone());
    let other = SAME.iter().find(|pair| pair.contains(&wanted.trim().to_lowercase().as_str()));
    like(wanted).or_else(|| other?.iter().find_map(|name| like(name)))
}

/// 0 is the same name; none is another program. A program that removes others is never what he meant.
fn likeness(name: &str, wanted: &str) -> Option<u8> {
    let plain = |s: &str| s.to_lowercase().chars().filter(|c| c.is_alphanumeric()).collect::<String>();
    let (n, w) = (plain(name), plain(wanted));
    if w.len() < 3 || ["uninstall", "desinstal", "remover"].iter().any(|bad| n.contains(bad)) {
        return None;
    }
    if n == w {
        Some(0)
    } else if n.starts_with(&w) {
        Some(1)
    } else if name.to_lowercase().split(|c: char| !c.is_alphanumeric()).any(|word| word == w) {
        Some(2)
    } else {
        None
    }
}

/// Which program each name would open, in a file. Opens nothing, unless `--open` comes first.
pub fn time() {
    // SAFETY: the first COM call of this thread.
    let _ = unsafe { CoInitializeEx(None, COINIT_APARTMENTTHREADED) };
    let began = std::time::Instant::now();
    let all = programs().map(|p| p.len());
    let mut out = format!("{all:?} programas em {:?}\n", began.elapsed());
    let opens = std::env::args().any(|a| a == "--open");
    for name in std::env::args().skip_while(|a| a != "--time-launch").skip(1).filter(|a| a != "--open") {
        let found = find(&name);
        let opened = opens && found.as_ref().is_some_and(|(_, id)| open(&format!(r"shell:AppsFolder\{id}")));
        out += &format!("{name} -> {:?}, abriu: {opened}\n", found.map(|p| p.0));
    }
    let _ = std::fs::write(std::env::temp_dir().join("rika-abrir.txt"), out);
}
