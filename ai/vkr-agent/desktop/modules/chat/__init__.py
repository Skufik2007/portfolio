from desktop.core.module import AppModule, Command, Slot

from .widget import ChatPanel


class ChatModule(AppModule):
    id = "chat"
    title = "Ассистент"
    icon = ""
    slot = Slot.ASSISTANT
    order = 10

    def create_widget(self):
        self.panel = ChatPanel(self.ctx)
        return self.panel

    def commands(self):
        return [
            Command("Новый диалог", lambda: self.panel.clear(), "ассистент"),
            Command("Перейти к вводу сообщения", lambda: self.panel.input.setFocus(), "ассистент"),
        ]


def create_module() -> AppModule:
    return ChatModule()
