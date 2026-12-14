mod connect;
mod innertube;
mod offline;
mod server;

use connect::ConnectInfo;
use tauri::menu::{Menu, MenuItem, PredefinedMenuItem};
use tauri::tray::{MouseButton, MouseButtonState, TrayIconBuilder, TrayIconEvent};
use tauri::{Emitter, Manager, State, WindowEvent};

struct LocalApiState {
    url: String,
    connect_info: ConnectInfo,
}

#[tauri::command]
fn get_local_api_url(state: State<'_, LocalApiState>) -> String {
    state.url.clone()
}

#[tauri::command]
fn get_connect_info(state: State<'_, LocalApiState>) -> ConnectInfo {
    let mut info = state.connect_info.clone();
    // Refresh LAN IP dynamically in case Wi-Fi changed since launch
    let fresh_ip = connect::detect_lan_ip();
    info.host = fresh_ip.clone();
    info.pairing_code = format!("sonata://{fresh_ip}:{}?token={}", info.port, info.token);
    info
}

fn show_main_window(app: &tauri::AppHandle) {
    if let Some(window) = app.get_webview_window("main") {
        let _ = window.unminimize();
        let _ = window.show();
        let _ = window.set_focus();
    }
}

#[cfg_attr(mobile, tauri::mobile_entry_point)]
pub fn run() {
    tauri::Builder::default()
        .plugin(tauri_plugin_single_instance::init(|app, _args, _cwd| {
            show_main_window(app);
        }))
        .plugin(tauri_plugin_window_state::Builder::default().build())
        .setup(|app| {
            let app_data_dir = app
                .path()
                .app_local_data_dir()
                .unwrap_or_else(|_| std::env::temp_dir().join("sonata-desktop"));

            let port = tauri::async_runtime::block_on(server::start_local_server(
                app_data_dir.clone(),
            ))
            .map_err(|e| std::io::Error::new(std::io::ErrorKind::Other, e))?;

            let connect_info = tauri::async_runtime::block_on(connect::start_connect_hub(
                app_data_dir,
            ))
            .map_err(|e| std::io::Error::new(std::io::ErrorKind::Other, e))?;

            let local_url = format!("http://127.0.0.1:{port}");
            app.manage(LocalApiState {
                url: local_url,
                connect_info,
            });

            // Build system tray menu
            let show_item =
                MenuItem::with_id(app, "show", "Tampilkan Sonata", true, None::<&str>)?;
            let sep1 = PredefinedMenuItem::separator(app)?;
            let toggle_item =
                MenuItem::with_id(app, "toggle", "Play / Pause", true, None::<&str>)?;
            let prev_item =
                MenuItem::with_id(app, "prev", "Lagu Sebelumnya", true, None::<&str>)?;
            let next_item =
                MenuItem::with_id(app, "next", "Lagu Berikutnya", true, None::<&str>)?;
            let sep2 = PredefinedMenuItem::separator(app)?;
            let quit_item = MenuItem::with_id(app, "quit", "Keluar", true, None::<&str>)?;

            let menu = Menu::with_items(
                app,
                &[
                    &show_item,
                    &sep1,
                    &toggle_item,
                    &prev_item,
                    &next_item,
                    &sep2,
                    &quit_item,
                ],
            )?;

            let mut tray_builder = TrayIconBuilder::with_id("sonata-tray")
                .menu(&menu)
                .tooltip("Sonata")
                .show_menu_on_left_click(false)
                .on_menu_event(|app, event| match event.id.as_ref() {
                    "show" => show_main_window(app),
                    "toggle" => {
                        let _ = app.emit("sonata://media-control", "toggle");
                    }
                    "prev" => {
                        let _ = app.emit("sonata://media-control", "prev");
                    }
                    "next" => {
                        let _ = app.emit("sonata://media-control", "next");
                    }
                    "quit" => {
                        app.exit(0);
                    }
                    _ => {}
                })
                .on_tray_icon_event(|tray, event| {
                    if let TrayIconEvent::Click {
                        button: MouseButton::Left,
                        button_state: MouseButtonState::Up,
                        ..
                    } = event
                    {
                        show_main_window(tray.app_handle());
                    }
                });

            if let Some(icon) = app.default_window_icon() {
                tray_builder = tray_builder.icon(icon.clone());
            }

            let _tray = tray_builder.build(app)?;

            Ok(())
        })
        .on_window_event(|window, event| {
            if let WindowEvent::CloseRequested { api, .. } = event {
                api.prevent_close();
                let _ = window.hide();
            }
        })
        .invoke_handler(tauri::generate_handler![get_local_api_url, get_connect_info])
        .run(tauri::generate_context!())
        .expect("error while running Sonata Desktop");
}
