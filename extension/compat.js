import * as Main from 'resource:///org/gnome/shell/ui/main.js';
import * as PopupMenu from 'resource:///org/gnome/shell/ui/popupMenu.js';

// GNOME 50 marks non-activatable menu items insensitive; keep their theme colors
// while disabling their click gesture so informational rows do not close the menu.
export function informationItem(styleClass = null) {
    const item = new PopupMenu.PopupBaseMenuItem({reactive: true, hover: false, can_focus: false, style_class: styleClass});
    // Shell 46 uses ClickAction; newer Shell releases use ClickGesture.
    const click = item._clickGesture ?? item._clickAction;
    if (click) click.enabled = false;
    return item;
}

export function moveIndicator(indicator, position) {
    const boxes = {left: Main.panel._leftBox, center: Main.panel._centerBox, right: Main.panel._rightBox};
    const container = indicator.container;
    container.get_parent().remove_child(container);
    boxes[position].insert_child_at_index(container, 0);
}
