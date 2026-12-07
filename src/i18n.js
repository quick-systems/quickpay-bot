"use strict";

const BOT_LOCALES = ["en", "pl", "de", "fr", "es", "it", "pt", "cs"];

const DISCORD_LOCALES = { pl: "pl", de: "de", fr: "fr", es: "es-ES", it: "it", pt: "pt-BR", cs: "cs" };

const ROWS = [
  ["Shop", { pl: "Sklep", de: "Shop", fr: "Boutique", es: "Tienda", it: "Negozio", pt: "Loja", cs: "Obchod" }],
  ["Discount code **{code}** will be applied at checkout.", {
    pl: "Kod rabatowy **{code}** zostanie użyty przy płatności.",
    de: "Der Rabattcode **{code}** wird an der Kasse angewendet.",
    fr: "Le code promo **{code}** sera appliqué au paiement.",
    es: "El código de descuento **{code}** se aplicará al pagar.",
    it: "Il codice sconto **{code}** verrà applicato al pagamento.",
    pt: "O cupom **{code}** será aplicado no pagamento.",
    cs: "Slevový kód **{code}** se použije při platbě.",
  }],
  ["Select a product", { pl: "Wybierz produkt", de: "Produkt auswählen", fr: "Choisissez un produit", es: "Elige un producto", it: "Scegli un prodotto", pt: "Escolha um produto", cs: "Vyber produkt" }],
  ["Everything here is sold out right now. Check back later.", {
    pl: "Wszystko jest teraz wyprzedane. Zajrzyj później.",
    de: "Gerade ist alles ausverkauft. Schau später wieder vorbei.",
    fr: "Tout est épuisé pour le moment. Revenez plus tard.",
    es: "Ahora mismo todo está agotado. Vuelve más tarde.",
    it: "Al momento è tutto esaurito. Torna più tardi.",
    pt: "Tudo está esgotado agora. Volte mais tarde.",
    cs: "Všechno je teď vyprodané. Zkus to později.",
  }],
  ["Nothing on sale", { pl: "Nic nie jest w sprzedaży", de: "Nichts im Angebot", fr: "Rien en vente", es: "Nada a la venta", it: "Niente in vendita", pt: "Nada à venda", cs: "Nic se neprodává" }],
  ["This server has no products yet.", {
    pl: "Ten serwer nie ma jeszcze produktów.", de: "Dieser Server hat noch keine Produkte.", fr: "Ce serveur n'a pas encore de produits.",
    es: "Este servidor todavía no tiene productos.", it: "Questo server non ha ancora prodotti.", pt: "Este servidor ainda não tem produtos.", cs: "Tento server zatím nemá žádné produkty.",
  }],
  ["Shop not open yet", { pl: "Sklep nie jest jeszcze otwarty", de: "Shop noch nicht geöffnet", fr: "Boutique pas encore ouverte", es: "La tienda aún no está abierta", it: "Negozio non ancora aperto", pt: "A loja ainda não abriu", cs: "Obchod ještě není otevřený" }],
  ["Almost there", { pl: "Prawie gotowe", de: "Fast geschafft", fr: "Presque fini", es: "Ya casi está", it: "Ci siamo quasi", pt: "Quase lá", cs: "Skoro hotovo" }],
  ["Your payment link is ready. Finish it in your browser.", {
    pl: "Twój link do płatności jest gotowy. Dokończ płatność w przeglądarce.",
    de: "Dein Zahlungslink ist bereit. Schließe die Zahlung im Browser ab.",
    fr: "Votre lien de paiement est prêt. Terminez le paiement dans votre navigateur.",
    es: "Tu enlace de pago está listo. Termina el pago en tu navegador.",
    it: "Il tuo link di pagamento è pronto. Completa il pagamento nel browser.",
    pt: "Seu link de pagamento está pronto. Conclua no navegador.",
    cs: "Tvůj platební odkaz je připravený. Dokonči platbu v prohlížeči.",
  }],
  ["Pay now", { pl: "Zapłać teraz", de: "Jetzt bezahlen", fr: "Payer maintenant", es: "Pagar ahora", it: "Paga ora", pt: "Pagar agora", cs: "Zaplatit" }],
  ["Once payment succeeds your product is delivered automatically and you get a DM.", {
    pl: "Po udanej płatności produkt zostanie dostarczony automatycznie, a Ty dostaniesz wiadomość prywatną.",
    de: "Nach erfolgreicher Zahlung wird dein Produkt automatisch geliefert und du bekommst eine DM.",
    fr: "Une fois le paiement réussi, votre produit est livré automatiquement et vous recevez un message privé.",
    es: "Cuando el pago se complete, tu producto se entregará automáticamente y recibirás un mensaje privado.",
    it: "Dopo il pagamento il prodotto viene consegnato automaticamente e ricevi un messaggio privato.",
    pt: "Quando o pagamento for aprovado, seu produto é entregue automaticamente e você recebe uma mensagem privada.",
    cs: "Po úspěšné platbě se produkt doručí automaticky a dostaneš soukromou zprávu.",
  }],
  ["Payment complete", { pl: "Płatność zakończona", de: "Zahlung abgeschlossen", fr: "Paiement terminé", es: "Pago completado", it: "Pagamento completato", pt: "Pagamento concluído", cs: "Platba dokončena" }],
  ["**{product}** is yours. Check your DMs for the details.", {
    pl: "**{product}** jest Twój. Szczegóły znajdziesz w wiadomościach prywatnych.",
    de: "**{product}** gehört dir. Die Details findest du in deinen DMs.",
    fr: "**{product}** est à vous. Consultez vos messages privés pour les détails.",
    es: "**{product}** ya es tuyo. Revisa tus mensajes privados para ver los detalles.",
    it: "**{product}** è tuo. Controlla i messaggi privati per i dettagli.",
    pt: "**{product}** é seu. Veja os detalhes nas suas mensagens privadas.",
    cs: "**{product}** je tvůj. Podrobnosti najdeš v soukromých zprávách.",
  }],
  ["Purchase complete", { pl: "Zakup zakończony", de: "Kauf abgeschlossen", fr: "Achat terminé", es: "Compra completada", it: "Acquisto completato", pt: "Compra concluída", cs: "Nákup dokončen" }],
  ["Thanks for your support. **{product}** is now yours.", {
    pl: "Dzięki za wsparcie. **{product}** jest już Twój.",
    de: "Danke für deine Unterstützung. **{product}** gehört jetzt dir.",
    fr: "Merci pour votre soutien. **{product}** est maintenant à vous.",
    es: "Gracias por tu apoyo. **{product}** ya es tuyo.",
    it: "Grazie per il supporto. **{product}** ora è tuo.",
    pt: "Obrigado pelo apoio. **{product}** agora é seu.",
    cs: "Díky za podporu. **{product}** je teď tvůj.",
  }],
  ["Lost this message? Run /purchases in the server to see it again.", {
    pl: "Nie możesz znaleźć tej wiadomości? Użyj /purchases na serwerze, żeby zobaczyć ją ponownie.",
    de: "Nachricht verloren? Nutze /purchases auf dem Server, um sie wieder zu sehen.",
    fr: "Message perdu ? Utilisez /purchases sur le serveur pour le revoir.",
    es: "¿Perdiste este mensaje? Usa /purchases en el servidor para verlo de nuevo.",
    it: "Hai perso questo messaggio? Usa /purchases nel server per rivederlo.",
    pt: "Perdeu esta mensagem? Use /purchases no servidor para vê-la de novo.",
    cs: "Nemůžeš tuto zprávu najít? Použij na serveru /purchases a uvidíš ji znovu.",
  }],
  ["Your purchases", { pl: "Twoje zakupy", de: "Deine Käufe", fr: "Vos achats", es: "Tus compras", it: "I tuoi acquisti", pt: "Suas compras", cs: "Tvoje nákupy" }],
  ["You have not bought anything here yet. Use /buy to see what is on sale.", {
    pl: "Nie masz tu jeszcze żadnych zakupów. Użyj /buy, żeby zobaczyć ofertę.",
    de: "Du hast hier noch nichts gekauft. Nutze /buy, um das Angebot zu sehen.",
    fr: "Vous n'avez encore rien acheté ici. Utilisez /buy pour voir ce qui est en vente.",
    es: "Todavía no has comprado nada aquí. Usa /buy para ver qué hay a la venta.",
    it: "Non hai ancora acquistato nulla qui. Usa /buy per vedere cosa è in vendita.",
    pt: "Você ainda não comprou nada aqui. Use /buy para ver o que está à venda.",
    cs: "Zatím tu nemáš žádné nákupy. Použij /buy a podívej se, co je v nabídce.",
  }],
  ["Something went wrong", { pl: "Coś poszło nie tak", de: "Etwas ist schiefgelaufen", fr: "Un problème est survenu", es: "Algo salió mal", it: "Qualcosa è andato storto", pt: "Algo deu errado", cs: "Něco se pokazilo" }],
  ["Payment link expired", { pl: "Link do płatności wygasł", de: "Zahlungslink abgelaufen", fr: "Lien de paiement expiré", es: "Enlace de pago caducado", it: "Link di pagamento scaduto", pt: "Link de pagamento expirado", cs: "Platnost odkazu vypršela" }],
  ["Payment canceled", { pl: "Płatność anulowana", de: "Zahlung abgebrochen", fr: "Paiement annulé", es: "Pago cancelado", it: "Pagamento annullato", pt: "Pagamento cancelado", cs: "Platba zrušena" }],
  ["Store", { pl: "Sklep", de: "Store", fr: "Boutique", es: "Tienda", it: "Store", pt: "Loja", cs: "Obchod" }],
  ["Checkout ready", { pl: "Płatność gotowa", de: "Kasse bereit", fr: "Paiement prêt", es: "Pago listo", it: "Pagamento pronto", pt: "Pagamento pronto", cs: "Platba připravena" }],
  ["Open checkout", { pl: "Otwórz płatność", de: "Kasse öffnen", fr: "Ouvrir le paiement", es: "Abrir el pago", it: "Apri il pagamento", pt: "Abrir pagamento", cs: "Otevřít platbu" }],
  ["🎮 Item shop", { pl: "🎮 Sklep z przedmiotami", de: "🎮 Item-Shop", fr: "🎮 Boutique d'objets", es: "🎮 Tienda de objetos", it: "🎮 Negozio oggetti", pt: "🎮 Loja de itens", cs: "🎮 Obchod s předměty" }],
  ["⚡ Ready, player one", { pl: "⚡ Gotowy, graczu?", de: "⚡ Bereit, Spieler eins", fr: "⚡ Prêt, joueur un", es: "⚡ Listo, jugador uno", it: "⚡ Pronto, giocatore uno", pt: "⚡ Pronto, jogador um", cs: "⚡ Připraven, hráči jedna" }],
  ["Insert coin", { pl: "Wrzuć monetę", de: "Münze einwerfen", fr: "Insérez une pièce", es: "Inserta moneda", it: "Inserisci moneta", pt: "Insira a moeda", cs: "Vhoď minci" }],
  ["🏆 Unlocked", { pl: "🏆 Odblokowano", de: "🏆 Freigeschaltet", fr: "🏆 Débloqué", es: "🏆 Desbloqueado", it: "🏆 Sbloccato", pt: "🏆 Desbloqueado", cs: "🏆 Odemčeno" }],
  ["🏆 Loot delivered", { pl: "🏆 Łup dostarczony", de: "🏆 Beute geliefert", fr: "🏆 Butin livré", es: "🏆 Botín entregado", it: "🏆 Bottino consegnato", pt: "🏆 Loot entregue", cs: "🏆 Kořist doručena" }],
  ["Royal treasury", { pl: "Królewski skarbiec", de: "Königliche Schatzkammer", fr: "Trésor royal", es: "Tesoro real", it: "Tesoro reale", pt: "Tesouro real", cs: "Královská pokladnice" }],
  ["Your order awaits", { pl: "Twoje zamówienie czeka", de: "Deine Bestellung wartet", fr: "Votre commande vous attend", es: "Tu pedido te espera", it: "Il tuo ordine ti aspetta", pt: "Seu pedido está à sua espera", cs: "Tvoje objednávka čeká" }],
  ["Complete purchase", { pl: "Dokończ zakup", de: "Kauf abschließen", fr: "Finaliser l'achat", es: "Completar la compra", it: "Completa l'acquisto", pt: "Concluir compra", cs: "Dokončit nákup" }],
  ["Welcome to the court", { pl: "Witaj na dworze", de: "Willkommen am Hof", fr: "Bienvenue à la cour", es: "Bienvenido a la corte", it: "Benvenuto a corte", pt: "Bem-vindo à corte", cs: "Vítej u dvora" }],
  ["Catalogue", { pl: "Katalog", de: "Katalog", fr: "Catalogue", es: "Catálogo", it: "Catalogo", pt: "Catálogo", cs: "Katalog" }],
  ["Payment link", { pl: "Link do płatności", de: "Zahlungslink", fr: "Lien de paiement", es: "Enlace de pago", it: "Link di pagamento", pt: "Link de pagamento", cs: "Platební odkaz" }],
  ["Pay securely", { pl: "Zapłać bezpiecznie", de: "Sicher bezahlen", fr: "Payer en toute sécurité", es: "Pagar de forma segura", it: "Paga in sicurezza", pt: "Pagar com segurança", cs: "Zaplatit bezpečně" }],
  ["Order confirmed", { pl: "Zamówienie potwierdzone", de: "Bestellung bestätigt", fr: "Commande confirmée", es: "Pedido confirmado", it: "Ordine confermato", pt: "Pedido confirmado", cs: "Objednávka potvrzena" }],
  ["Order confirmation", { pl: "Potwierdzenie zamówienia", de: "Bestellbestätigung", fr: "Confirmation de commande", es: "Confirmación del pedido", it: "Conferma dell'ordine", pt: "Confirmação do pedido", cs: "Potvrzení objednávky" }],
  ["**{product}** is yours. Your DMs are closed, so run `/purchases` to see the details.", {
    pl: "**{product}** jest Twój. Masz zamknięte wiadomości prywatne, więc użyj `/purchases`, żeby zobaczyć szczegóły.",
    de: "**{product}** gehört dir. Deine DMs sind geschlossen, nutze `/purchases`, um die Details zu sehen.",
    fr: "**{product}** est à vous. Vos messages privés sont fermés, utilisez `/purchases` pour voir les détails.",
    es: "**{product}** ya es tuyo. Tus mensajes privados están cerrados, así que usa `/purchases` para ver los detalles.",
    it: "**{product}** è tuo. I tuoi messaggi privati sono chiusi, usa `/purchases` per vedere i dettagli.",
    pt: "**{product}** é seu. Suas mensagens privadas estão fechadas, então use `/purchases` para ver os detalhes.",
    cs: "**{product}** je tvůj. Máš zavřené soukromé zprávy, tak použij `/purchases` a uvidíš podrobnosti.",
  }],
  ["your order", { pl: "Twoje zamówienie", de: "deine Bestellung", fr: "votre commande", es: "tu pedido", it: "il tuo ordine", pt: "seu pedido", cs: "tvoje objednávka" }],
  ["The link for {name} timed out before it was paid, and nothing was charged.", {
    pl: "Link dla {name} wygasł przed opłaceniem i nic nie zostało pobrane.",
    de: "Der Link für {name} ist abgelaufen, bevor bezahlt wurde. Es wurde nichts abgebucht.",
    fr: "Le lien pour {name} a expiré avant le paiement, et rien n'a été débité.",
    es: "El enlace para {name} caducó antes de pagarse y no se ha cobrado nada.",
    it: "Il link per {name} è scaduto prima del pagamento e non è stato addebitato nulla.",
    pt: "O link para {name} expirou antes do pagamento e nada foi cobrado.",
    cs: "Odkaz pro {name} vypršel dřív, než byl zaplacen, a nic nebylo strženo.",
  }],
  ["-# Run `/buy` again to get a fresh link.", {
    pl: "-# Użyj `/buy` ponownie, żeby dostać nowy link.", de: "-# Nutze `/buy` erneut für einen neuen Link.", fr: "-# Utilisez à nouveau `/buy` pour obtenir un nouveau lien.",
    es: "-# Usa `/buy` de nuevo para obtener un enlace nuevo.", it: "-# Usa di nuovo `/buy` per ottenere un nuovo link.", pt: "-# Use `/buy` de novo para receber um novo link.", cs: "-# Použij znovu `/buy` a získáš nový odkaz.",
  }],
  ["Checkout for {name} was closed and nothing was charged.", {
    pl: "Płatność za {name} została zamknięta i nic nie zostało pobrane.",
    de: "Die Zahlung für {name} wurde geschlossen. Es wurde nichts abgebucht.",
    fr: "Le paiement pour {name} a été fermé et rien n'a été débité.",
    es: "El pago de {name} se cerró y no se ha cobrado nada.",
    it: "Il pagamento per {name} è stato chiuso e non è stato addebitato nulla.",
    pt: "O pagamento de {name} foi fechado e nada foi cobrado.",
    cs: "Platba za {name} byla zavřena a nic nebylo strženo.",
  }],
  ["-# Run `/buy` again whenever you are ready.", {
    pl: "-# Użyj `/buy` ponownie, kiedy zechcesz.", de: "-# Nutze `/buy` erneut, wann immer du bereit bist.", fr: "-# Utilisez à nouveau `/buy` quand vous voulez.",
    es: "-# Usa `/buy` de nuevo cuando quieras.", it: "-# Usa di nuovo `/buy` quando vuoi.", pt: "-# Use `/buy` de novo quando quiser.", cs: "-# Použij znovu `/buy`, až budeš chtít.",
  }],
  ["Try again in a moment.", { pl: "Spróbuj ponownie za chwilę.", de: "Versuch es gleich noch einmal.", fr: "Réessayez dans un instant.", es: "Inténtalo de nuevo en un momento.", it: "Riprova tra un momento.", pt: "Tente novamente em instantes.", cs: "Zkus to znovu za chvíli." }],
  ["{count} days", {
    en: { one: "{count} day", other: "{count} days" },
    pl: { one: "{count} dzień", few: "{count} dni", many: "{count} dni", other: "{count} dnia" },
    de: { one: "{count} Tag", other: "{count} Tage" },
    fr: { one: "{count} jour", other: "{count} jours" },
    es: { one: "{count} día", other: "{count} días" },
    it: { one: "{count} giorno", other: "{count} giorni" },
    pt: { one: "{count} dia", other: "{count} dias" },
    cs: { one: "{count} den", few: "{count} dny", many: "{count} dne", other: "{count} dní" },
  }],
  ["{count} left", {
    en: { one: "{count} left", other: "{count} left" },
    pl: { one: "został {count}", few: "zostały {count}", many: "zostało {count}", other: "zostało {count}" },
    de: { one: "noch {count}", other: "noch {count}" },
    fr: { one: "{count} restant", other: "{count} restants" },
    es: { one: "queda {count}", other: "quedan {count}" },
    it: { one: "ne resta {count}", other: "ne restano {count}" },
    pt: { one: "resta {count}", other: "restam {count}" },
    cs: { one: "zbývá {count}", few: "zbývají {count}", many: "zbývá {count}", other: "zbývá {count}" },
  }],
  ["{duration} access", { pl: "dostęp na {duration}", de: "{duration} Zugang", fr: "accès {duration}", es: "acceso de {duration}", it: "accesso di {duration}", pt: "acesso por {duration}", cs: "přístup na {duration}" }],
  ["sold out", { pl: "wyprzedane", de: "ausverkauft", fr: "épuisé", es: "agotado", it: "esaurito", pt: "esgotado", cs: "vyprodáno" }],
  ["Refunded", { pl: "Zwrócono", de: "Erstattet", fr: "Remboursé", es: "Reembolsado", it: "Rimborsato", pt: "Reembolsado", cs: "Vráceno" }],
  ["Reversed after a payment dispute", { pl: "Cofnięte po sporze o płatność", de: "Nach einer Zahlungsanfechtung rückgängig gemacht", fr: "Annulé après un litige de paiement", es: "Revertido tras una disputa de pago", it: "Stornato dopo una contestazione del pagamento", pt: "Revertido após uma disputa de pagamento", cs: "Zrušeno po sporu o platbu" }],
  ["Delivered · Payment disputed", { pl: "Dostarczone · Płatność sporna", de: "Geliefert · Zahlung angefochten", fr: "Livré · Paiement contesté", es: "Entregado · Pago en disputa", it: "Consegnato · Pagamento contestato", pt: "Entregue · Pagamento contestado", cs: "Doručeno · Platba ve sporu" }],
  ["On hold, payment disputed", { pl: "Wstrzymane, płatność sporna", de: "Angehalten, Zahlung angefochten", fr: "En attente, paiement contesté", es: "En espera, pago en disputa", it: "In sospeso, pagamento contestato", pt: "Em espera, pagamento contestado", cs: "Pozastaveno, platba ve sporu" }],
  ["Delivered", { pl: "Dostarczone", de: "Geliefert", fr: "Livré", es: "Entregado", it: "Consegnato", pt: "Entregue", cs: "Doručeno" }],
  ["Pending", { pl: "Oczekuje", de: "Ausstehend", fr: "En attente", es: "Pendiente", it: "In attesa", pt: "Pendente", cs: "Čeká" }],
  ["Role ended", { pl: "Rola wygasła", de: "Rolle beendet", fr: "Rôle terminé", es: "Rol finalizado", it: "Ruolo terminato", pt: "Cargo encerrado", cs: "Role skončila" }],
  ["Role ends {time}", { pl: "Rola wygasa {time}", de: "Rolle endet {time}", fr: "Le rôle se termine {time}", es: "El rol termina {time}", it: "Il ruolo termina {time}", pt: "O cargo termina {time}", cs: "Role končí {time}" }],
  ["Code", { pl: "Kod", de: "Code", fr: "Code", es: "Código", it: "Codice", pt: "Código", cs: "Kód" }],
  ["-# Codes are hidden until the dispute closes.", {
    pl: "-# Kody są ukryte do zakończenia sporu.", de: "-# Codes bleiben verborgen, bis die Anfechtung abgeschlossen ist.", fr: "-# Les codes sont masqués jusqu'à la fin du litige.",
    es: "-# Los códigos están ocultos hasta que se cierre la disputa.", it: "-# I codici sono nascosti finché la contestazione non si chiude.", pt: "-# Os códigos ficam ocultos até a disputa ser encerrada.", cs: "-# Kódy jsou skryté, dokud spor neskončí.",
  }],
  ["-# The full message is in the DM you got after buying.", {
    pl: "-# Pełna wiadomość jest w prywatnej wiadomości otrzymanej po zakupie.", de: "-# Die vollständige Nachricht steht in der DM, die du nach dem Kauf bekommen hast.", fr: "-# Le message complet se trouve dans le message privé reçu après l'achat.",
    es: "-# El mensaje completo está en el mensaje privado que recibiste tras la compra.", it: "-# Il messaggio completo è nel messaggio privato ricevuto dopo l'acquisto.", pt: "-# A mensagem completa está na mensagem privada que você recebeu após a compra.", cs: "-# Celá zpráva je v soukromé zprávě, která přišla po nákupu.",
  }],
  ["From the seller", { pl: "Od sprzedawcy", de: "Vom Verkäufer", fr: "Du vendeur", es: "Del vendedor", it: "Dal venditore", pt: "Do vendedor", cs: "Od prodávajícího" }],
  ["-# Your role has been added in **{server}**.", {
    pl: "-# Twoja rola została dodana na **{server}**.", de: "-# Deine Rolle wurde auf **{server}** hinzugefügt.", fr: "-# Votre rôle a été ajouté sur **{server}**.",
    es: "-# Tu rol se ha añadido en **{server}**.", it: "-# Il tuo ruolo è stato aggiunto in **{server}**.", pt: "-# Seu cargo foi adicionado em **{server}**.", cs: "-# Tvoje role byla přidána na **{server}**.",
  }],
  ["-# It lasts until {date}.", { pl: "-# Obowiązuje do {date}.", de: "-# Sie gilt bis {date}.", fr: "-# Il dure jusqu'au {date}.", es: "-# Dura hasta el {date}.", it: "-# Dura fino al {date}.", pt: "-# Vale até {date}.", cs: "-# Platí do {date}." }],
  ["Your code", { pl: "Twój kod", de: "Dein Code", fr: "Votre code", es: "Tu código", it: "Il tuo codice", pt: "Seu código", cs: "Tvůj kód" }],
  ["the server", { pl: "serwerze", de: "dem Server", fr: "le serveur", es: "el servidor", it: "il server", pt: "o servidor", cs: "serveru" }],
  ["Access ended", { pl: "Dostęp wygasł", de: "Zugang beendet", fr: "Accès terminé", es: "Acceso finalizado", it: "Accesso terminato", pt: "Acesso encerrado", cs: "Přístup skončil" }],
  ["The payment for your **{product}** purchase in **{server}** was reversed after a dispute with your bank, so the role was removed.", {
    pl: "Płatność za **{product}** na **{server}** została cofnięta po sporze z Twoim bankiem, więc rola została usunięta.",
    de: "Die Zahlung für deinen Kauf **{product}** auf **{server}** wurde nach einer Anfechtung bei deiner Bank rückgängig gemacht, daher wurde die Rolle entfernt.",
    fr: "Le paiement de votre achat **{product}** sur **{server}** a été annulé après un litige avec votre banque, le rôle a donc été retiré.",
    es: "El pago de tu compra **{product}** en **{server}** se revirtió tras una disputa con tu banco, así que se quitó el rol.",
    it: "Il pagamento del tuo acquisto **{product}** in **{server}** è stato stornato dopo una contestazione con la tua banca, quindi il ruolo è stato rimosso.",
    pt: "O pagamento da sua compra **{product}** em **{server}** foi revertido após uma disputa com seu banco, então o cargo foi removido.",
    cs: "Platba za tvůj nákup **{product}** na **{server}** byla po sporu s tvou bankou zrušena, takže role byla odebrána.",
  }],
  ["Purchase refunded", { pl: "Zakup zwrócony", de: "Kauf erstattet", fr: "Achat remboursé", es: "Compra reembolsada", it: "Acquisto rimborsato", pt: "Compra reembolsada", cs: "Nákup vrácen" }],
  ["Your **{product}** purchase in **{server}** was refunded, so the role was removed.", {
    pl: "Zakup **{product}** na **{server}** został zwrócony, więc rola została usunięta.",
    de: "Dein Kauf **{product}** auf **{server}** wurde erstattet, daher wurde die Rolle entfernt.",
    fr: "Votre achat **{product}** sur **{server}** a été remboursé, le rôle a donc été retiré.",
    es: "Tu compra **{product}** en **{server}** se reembolsó, así que se quitó el rol.",
    it: "Il tuo acquisto **{product}** in **{server}** è stato rimborsato, quindi il ruolo è stato rimosso.",
    pt: "Sua compra **{product}** em **{server}** foi reembolsada, então o cargo foi removido.",
    cs: "Tvůj nákup **{product}** na **{server}** byl vrácen, takže role byla odebrána.",
  }],
  ["Your **{product}** access in **{server}** has ended.", {
    pl: "Twój dostęp **{product}** na **{server}** wygasł.", de: "Dein Zugang **{product}** auf **{server}** ist beendet.", fr: "Votre accès **{product}** sur **{server}** est terminé.",
    es: "Tu acceso **{product}** en **{server}** ha terminado.", it: "Il tuo accesso **{product}** in **{server}** è terminato.", pt: "Seu acesso **{product}** em **{server}** terminou.", cs: "Tvůj přístup **{product}** na **{server}** skončil.",
  }],
  ["-# Run /buy in the server to get it again.", {
    pl: "-# Użyj /buy na serwerze, żeby kupić go ponownie.", de: "-# Nutze /buy auf dem Server, um ihn erneut zu bekommen.", fr: "-# Utilisez /buy sur le serveur pour l'obtenir à nouveau.",
    es: "-# Usa /buy en el servidor para conseguirlo de nuevo.", it: "-# Usa /buy nel server per ottenerlo di nuovo.", pt: "-# Use /buy no servidor para obtê-lo de novo.", cs: "-# Použij na serveru /buy a získáš ho znovu.",
  }],
  ["-# You are buying from this server's seller, who is responsible for this purchase and its delivery. quickpay runs the checkout. See the [terms]({terms}) and the [privacy policy]({privacy}).", {
    pl: "-# Kupujesz od sprzedawcy z tego serwera, który odpowiada za ten zakup i jego dostarczenie. quickpay obsługuje płatność. Zobacz [regulamin]({terms}) oraz [politykę prywatności]({privacy}).",
    de: "-# Du kaufst beim Verkäufer dieses Servers, der für diesen Kauf und seine Lieferung verantwortlich ist. quickpay wickelt die Zahlung ab. Siehe [AGB]({terms}) und [Datenschutzerklärung]({privacy}).",
    fr: "-# Vous achetez auprès du vendeur de ce serveur, qui est responsable de cet achat et de sa livraison. quickpay gère le paiement. Consultez les [conditions]({terms}) et la [politique de confidentialité]({privacy}).",
    es: "-# Compras al vendedor de este servidor, que es responsable de esta compra y de su entrega. quickpay gestiona el pago. Consulta los [términos]({terms}) y la [política de privacidad]({privacy}).",
    it: "-# Acquisti dal venditore di questo server, che è responsabile di questo acquisto e della sua consegna. quickpay gestisce il pagamento. Consulta i [termini]({terms}) e [l'informativa sulla privacy]({privacy}).",
    pt: "-# Você está comprando do vendedor deste servidor, que é responsável por esta compra e sua entrega. O quickpay processa o pagamento. Veja os [termos]({terms}) e a [política de privacidade]({privacy}).",
    cs: "-# Nakupuješ od prodávajícího tohoto serveru, který odpovídá za tento nákup a jeho doručení. quickpay zajišťuje platbu. Viz [podmínky]({terms}) a [zásady ochrany soukromí]({privacy}).",
  }],
  ["Something went wrong. Try again in a moment.", {
    pl: "Coś poszło nie tak. Spróbuj ponownie za chwilę.", de: "Etwas ist schiefgelaufen. Versuch es gleich noch einmal.", fr: "Un problème est survenu. Réessayez dans un instant.",
    es: "Algo salió mal. Inténtalo de nuevo en un momento.", it: "Qualcosa è andato storto. Riprova tra un momento.", pt: "Algo deu errado. Tente novamente em instantes.", cs: "Něco se pokazilo. Zkus to znovu za chvíli.",
  }],
  ["How quickpay works", { pl: "Jak działa quickpay", de: "So funktioniert quickpay", fr: "Comment fonctionne quickpay", es: "Cómo funciona quickpay", it: "Come funziona quickpay", pt: "Como o quickpay funciona", cs: "Jak funguje quickpay" }],
  ["quickpay turns this server into a shop. Sellers connect their own Stripe account, so payments go straight to them. quickpay never holds the money.", {
    pl: "quickpay zamienia ten serwer w sklep. Sprzedawcy podłączają własne konto Stripe, więc płatności trafiają prosto do nich. quickpay nigdy nie przechowuje pieniędzy.",
    de: "quickpay macht diesen Server zu einem Shop. Verkäufer verbinden ihr eigenes Stripe-Konto, sodass Zahlungen direkt an sie gehen. quickpay verwahrt nie das Geld.",
    fr: "quickpay transforme ce serveur en boutique. Les vendeurs connectent leur propre compte Stripe, les paiements vont donc directement chez eux. quickpay ne détient jamais l'argent.",
    es: "quickpay convierte este servidor en una tienda. Los vendedores conectan su propia cuenta de Stripe, así que los pagos van directamente a ellos. quickpay nunca retiene el dinero.",
    it: "quickpay trasforma questo server in un negozio. I venditori collegano il proprio account Stripe, quindi i pagamenti vanno direttamente a loro. quickpay non trattiene mai il denaro.",
    pt: "O quickpay transforma este servidor em uma loja. Os vendedores conectam a própria conta Stripe, então os pagamentos vão direto para eles. O quickpay nunca fica com o dinheiro.",
    cs: "quickpay promění tento server v obchod. Prodávající si připojí vlastní účet Stripe, takže platby jdou přímo k nim. quickpay peníze nikdy nedrží.",
  }],
  ["Commands", { pl: "Komendy", de: "Befehle", fr: "Commandes", es: "Comandos", it: "Comandi", pt: "Comandos", cs: "Příkazy" }],
  ["browse and buy what this server sells", { pl: "przeglądaj i kupuj to, co sprzedaje ten serwer", de: "stöbere und kaufe, was dieser Server anbietet", fr: "parcourez et achetez ce que vend ce serveur", es: "explora y compra lo que vende este servidor", it: "sfoglia e acquista ciò che vende questo server", pt: "navegue e compre o que este servidor vende", cs: "procházej a kupuj, co tento server prodává" }],
  ["see what you bought here, including your codes", { pl: "zobacz swoje zakupy z tego serwera, razem z kodami", de: "sieh, was du hier gekauft hast, inklusive Codes", fr: "voyez ce que vous avez acheté ici, codes compris", es: "mira lo que compraste aquí, incluidos tus códigos", it: "vedi cosa hai acquistato qui, codici inclusi", pt: "veja o que você comprou aqui, incluindo seus códigos", cs: "zobraz své nákupy tady, včetně kódů" }],
  ["manage your products, codes and payouts", { pl: "zarządzaj produktami, kodami i wypłatami", de: "verwalte Produkte, Codes und Auszahlungen", fr: "gérez vos produits, codes et versements", es: "gestiona tus productos, códigos y pagos", it: "gestisci prodotti, codici e pagamenti", pt: "gerencie seus produtos, códigos e repasses", cs: "spravuj produkty, kódy a výplaty" }],
  ["-# Free to start, with a small fee per sale. Pro removes the fee entirely.", {
    pl: "-# Start za darmo, z niewielką opłatą od sprzedaży. Pro całkowicie usuwa opłatę.", de: "-# Kostenlos starten, mit einer kleinen Gebühr pro Verkauf. Pro entfernt die Gebühr komplett.", fr: "-# Gratuit pour commencer, avec de petits frais par vente. Pro supprime entièrement les frais.",
    es: "-# Empieza gratis, con una pequeña comisión por venta. Pro elimina la comisión por completo.", it: "-# Inizia gratis, con una piccola commissione per vendita. Pro elimina del tutto la commissione.", pt: "-# Comece grátis, com uma pequena taxa por venda. O Pro remove a taxa totalmente.", cs: "-# Začátek zdarma, s malým poplatkem za prodej. Pro poplatek úplně odstraní.",
  }],
  ["Your dashboard", { pl: "Twój panel", de: "Dein Dashboard", fr: "Votre tableau de bord", es: "Tu panel", it: "La tua dashboard", pt: "Seu painel", cs: "Tvůj panel" }],
  ["Products, discount codes, sales and payouts all live here.", {
    pl: "Produkty, kody rabatowe, sprzedaż i wypłaty są w jednym miejscu.", de: "Produkte, Rabattcodes, Verkäufe und Auszahlungen findest du hier.", fr: "Produits, codes promo, ventes et versements sont tous ici.",
    es: "Productos, códigos de descuento, ventas y pagos están aquí.", it: "Prodotti, codici sconto, vendite e pagamenti sono tutti qui.", pt: "Produtos, cupons, vendas e repasses ficam todos aqui.", cs: "Produkty, slevové kódy, prodeje a výplaty najdeš tady.",
  }],
  ["Open dashboard", { pl: "Otwórz panel", de: "Dashboard öffnen", fr: "Ouvrir le tableau de bord", es: "Abrir el panel", it: "Apri la dashboard", pt: "Abrir o painel", cs: "Otevřít panel" }],
  ["This server's shop is not linked to a seller account yet. The Discord server owner can link one in the quickpay dashboard.", {
    pl: "Sklep tego serwera nie jest jeszcze połączony z kontem sprzedawcy. Właściciel serwera Discord może je połączyć w panelu quickpay.",
    de: "Der Shop dieses Servers ist noch mit keinem Verkäuferkonto verknüpft. Der Besitzer des Discord-Servers kann eines im quickpay-Dashboard verknüpfen.",
    fr: "La boutique de ce serveur n'est pas encore liée à un compte vendeur. Le propriétaire du serveur Discord peut en lier un dans le tableau de bord quickpay.",
    es: "La tienda de este servidor todavía no está vinculada a una cuenta de vendedor. El propietario del servidor de Discord puede vincular una en el panel de quickpay.",
    it: "Il negozio di questo server non è ancora collegato a un account venditore. Il proprietario del server Discord può collegarne uno nella dashboard di quickpay.",
    pt: "A loja deste servidor ainda não está vinculada a uma conta de vendedor. O dono do servidor no Discord pode vincular uma no painel do quickpay.",
    cs: "Obchod tohoto serveru zatím není propojený s účtem prodávajícího. Majitel Discord serveru ho může propojit v panelu quickpay.",
  }],
  ["This server's seller has not connected Stripe yet, so nothing can be sold here. Only the account that receives payments can fix it.", {
    pl: "Sprzedawca tego serwera nie podłączył jeszcze Stripe, więc nic nie może być tu sprzedane. Naprawić to może tylko konto, które odbiera płatności.",
    de: "Der Verkäufer dieses Servers hat Stripe noch nicht verbunden, daher kann hier nichts verkauft werden. Nur das Konto, das Zahlungen erhält, kann das beheben.",
    fr: "Le vendeur de ce serveur n'a pas encore connecté Stripe, rien ne peut donc être vendu ici. Seul le compte qui reçoit les paiements peut corriger cela.",
    es: "El vendedor de este servidor todavía no ha conectado Stripe, así que aquí no se puede vender nada. Solo la cuenta que recibe los pagos puede solucionarlo.",
    it: "Il venditore di questo server non ha ancora collegato Stripe, quindi qui non si può vendere nulla. Solo l'account che riceve i pagamenti può risolvere.",
    pt: "O vendedor deste servidor ainda não conectou a Stripe, então nada pode ser vendido aqui. Só a conta que recebe os pagamentos pode resolver isso.",
    cs: "Prodávající tohoto serveru ještě nepřipojil Stripe, takže se tu nedá nic prodat. Opravit to může jen účet, který přijímá platby.",
  }],
  ["This server's seller still has to finish Stripe setup before anything can be sold. Only the account that receives payments can finish it.", {
    pl: "Sprzedawca tego serwera musi jeszcze dokończyć konfigurację Stripe, zanim cokolwiek zostanie sprzedane. Dokończyć ją może tylko konto, które odbiera płatności.",
    de: "Der Verkäufer dieses Servers muss die Stripe-Einrichtung noch abschließen, bevor etwas verkauft werden kann. Nur das Konto, das Zahlungen erhält, kann sie abschließen.",
    fr: "Le vendeur de ce serveur doit encore terminer la configuration de Stripe avant de pouvoir vendre. Seul le compte qui reçoit les paiements peut la terminer.",
    es: "El vendedor de este servidor todavía tiene que terminar la configuración de Stripe antes de vender nada. Solo la cuenta que recibe los pagos puede terminarla.",
    it: "Il venditore di questo server deve ancora completare la configurazione di Stripe prima di poter vendere. Solo l'account che riceve i pagamenti può completarla.",
    pt: "O vendedor deste servidor ainda precisa concluir a configuração da Stripe antes de vender qualquer coisa. Só a conta que recebe os pagamentos pode concluir.",
    cs: "Prodávající tohoto serveru musí ještě dokončit nastavení Stripe, než bude možné něco prodat. Dokončit ho může jen účet, který přijímá platby.",
  }],
  ["This server cannot take payments yet, so nothing can be sold here.", {
    pl: "Ten serwer nie może jeszcze przyjmować płatności, więc nic nie może być tu sprzedane.", de: "Dieser Server kann noch keine Zahlungen annehmen, daher kann hier nichts verkauft werden.", fr: "Ce serveur ne peut pas encore accepter de paiements, rien ne peut donc être vendu ici.",
    es: "Este servidor todavía no puede aceptar pagos, así que aquí no se puede vender nada.", it: "Questo server non può ancora ricevere pagamenti, quindi qui non si può vendere nulla.", pt: "Este servidor ainda não pode receber pagamentos, então nada pode ser vendido aqui.", cs: "Tento server zatím nemůže přijímat platby, takže se tu nedá nic prodat.",
  }],
  ["Couldn't load products. Try again in a moment.", {
    pl: "Nie udało się wczytać produktów. Spróbuj ponownie za chwilę.", de: "Produkte konnten nicht geladen werden. Versuch es gleich noch einmal.", fr: "Impossible de charger les produits. Réessayez dans un instant.",
    es: "No se pudieron cargar los productos. Inténtalo de nuevo en un momento.", it: "Impossibile caricare i prodotti. Riprova tra un momento.", pt: "Não foi possível carregar os produtos. Tente novamente em instantes.", cs: "Produkty se nepodařilo načíst. Zkus to znovu za chvíli.",
  }],
  ["-# {count} more did not fit in this list.", {
    en: { one: "-# {count} more did not fit in this list.", other: "-# {count} more did not fit in this list." },
    pl: { one: "-# {count} kolejny nie zmieścił się na liście.", few: "-# {count} kolejne nie zmieściły się na liście.", many: "-# {count} kolejnych nie zmieściło się na liście.", other: "-# {count} kolejnych nie zmieściło się na liście." },
    de: { one: "-# {count} weiteres passte nicht in diese Liste.", other: "-# {count} weitere passten nicht in diese Liste." },
    fr: { one: "-# {count} autre ne tenait pas dans cette liste.", other: "-# {count} autres ne tenaient pas dans cette liste." },
    es: { one: "-# {count} más no cupo en esta lista.", other: "-# {count} más no cupieron en esta lista." },
    it: { one: "-# {count} altro non è entrato in questo elenco.", other: "-# Altri {count} non sono entrati in questo elenco." },
    pt: { one: "-# Mais {count} não coube nesta lista.", other: "-# Mais {count} não couberam nesta lista." },
    cs: { one: "-# {count} další se do seznamu nevešel.", few: "-# {count} další se do seznamu nevešly.", many: "-# {count} dalších se do seznamu nevešlo.", other: "-# {count} dalších se do seznamu nevešlo." },
  }],
  ["-# Only the first {count} products on sale fit in the menu.", {
    pl: "-# W menu mieści się tylko {count} pierwszych produktów w sprzedaży.", de: "-# Nur die ersten {count} Produkte im Angebot passen ins Menü.", fr: "-# Seuls les {count} premiers produits en vente tiennent dans le menu.",
    es: "-# Solo caben en el menú los primeros {count} productos a la venta.", it: "-# Nel menu entrano solo i primi {count} prodotti in vendita.", pt: "-# Só os primeiros {count} produtos à venda cabem no menu.", cs: "-# Do nabídky se vejde jen prvních {count} produktů v prodeji.",
  }],
  ["Can't buy this right now", { pl: "Teraz nie można tego kupić", de: "Das kann gerade nicht gekauft werden", fr: "Impossible d'acheter ceci pour le moment", es: "No se puede comprar ahora mismo", it: "Non puoi acquistarlo adesso", pt: "Não é possível comprar agora", cs: "Teď to nejde koupit" }],
  ["Couldn't start checkout.", { pl: "Nie udało się rozpocząć płatności.", de: "Die Zahlung konnte nicht gestartet werden.", fr: "Impossible de lancer le paiement.", es: "No se pudo iniciar el pago.", it: "Impossibile avviare il pagamento.", pt: "Não foi possível iniciar o pagamento.", cs: "Platbu se nepodařilo zahájit." }],
  ["Couldn't start checkout. Try again in a moment.", {
    pl: "Nie udało się rozpocząć płatności. Spróbuj ponownie za chwilę.", de: "Die Zahlung konnte nicht gestartet werden. Versuch es gleich noch einmal.", fr: "Impossible de lancer le paiement. Réessayez dans un instant.",
    es: "No se pudo iniciar el pago. Inténtalo de nuevo en un momento.", it: "Impossibile avviare il pagamento. Riprova tra un momento.", pt: "Não foi possível iniciar o pagamento. Tente novamente em instantes.", cs: "Platbu se nepodařilo zahájit. Zkus to znovu za chvíli.",
  }],
  ["Couldn't load your purchases. Try again in a moment.", {
    pl: "Nie udało się wczytać Twoich zakupów. Spróbuj ponownie za chwilę.", de: "Deine Käufe konnten nicht geladen werden. Versuch es gleich noch einmal.", fr: "Impossible de charger vos achats. Réessayez dans un instant.",
    es: "No se pudieron cargar tus compras. Inténtalo de nuevo en un momento.", it: "Impossibile caricare i tuoi acquisti. Riprova tra un momento.", pt: "Não foi possível carregar suas compras. Tente novamente em instantes.", cs: "Tvoje nákupy se nepodařilo načíst. Zkus to znovu za chvíli.",
  }],
  ["-# Showing your latest {count} purchases in this server.", {
    en: { one: "-# Showing your latest {count} purchase in this server.", other: "-# Showing your latest {count} purchases in this server." },
    pl: { one: "-# Pokazano Twój ostatni zakup na tym serwerze.", few: "-# Pokazano {count} ostatnie zakupy na tym serwerze.", many: "-# Pokazano {count} ostatnich zakupów na tym serwerze.", other: "-# Pokazano {count} ostatnich zakupów na tym serwerze." },
    de: { one: "-# Dein letzter Kauf auf diesem Server.", other: "-# Deine letzten {count} Käufe auf diesem Server." },
    fr: { one: "-# Votre dernier achat sur ce serveur.", other: "-# Vos {count} derniers achats sur ce serveur." },
    es: { one: "-# Tu última compra en este servidor.", other: "-# Tus últimas {count} compras en este servidor." },
    it: { one: "-# Il tuo ultimo acquisto in questo server.", other: "-# I tuoi ultimi {count} acquisti in questo server." },
    pt: { one: "-# Sua última compra neste servidor.", other: "-# Suas últimas {count} compras neste servidor." },
    cs: { one: "-# Tvůj poslední nákup na tomto serveru.", few: "-# Tvoje poslední {count} nákupy na tomto serveru.", many: "-# Tvých posledních {count} nákupů na tomto serveru.", other: "-# Tvých posledních {count} nákupů na tomto serveru." },
  }],
  ["Run `/buy` inside a server.", { pl: "Użyj `/buy` na serwerze.", de: "Nutze `/buy` auf einem Server.", fr: "Utilisez `/buy` dans un serveur.", es: "Usa `/buy` dentro de un servidor.", it: "Usa `/buy` all'interno di un server.", pt: "Use `/buy` dentro de um servidor.", cs: "Použij `/buy` na serveru." }],
  ["Run `/purchases` inside a server.", { pl: "Użyj `/purchases` na serwerze.", de: "Nutze `/purchases` auf einem Server.", fr: "Utilisez `/purchases` dans un serveur.", es: "Usa `/purchases` dentro de un servidor.", it: "Usa `/purchases` all'interno di un server.", pt: "Use `/purchases` dentro de um servidor.", cs: "Použij `/purchases` na serveru." }],
  ["Buy a product from this server", { pl: "Kup produkt z tego serwera", de: "Kaufe ein Produkt von diesem Server", fr: "Acheter un produit de ce serveur", es: "Compra un producto de este servidor", it: "Acquista un prodotto da questo server", pt: "Compre um produto deste servidor", cs: "Kup produkt z tohoto serveru" }],
  ["Discount code (optional)", { pl: "Kod rabatowy (opcjonalnie)", de: "Rabattcode (optional)", fr: "Code promo (facultatif)", es: "Código de descuento (opcional)", it: "Codice sconto (facoltativo)", pt: "Cupom de desconto (opcional)", cs: "Slevový kód (nepovinné)" }],
  ["See what you bought in this server", { pl: "Zobacz swoje zakupy na tym serwerze", de: "Sieh, was du auf diesem Server gekauft hast", fr: "Voir ce que vous avez acheté sur ce serveur", es: "Mira lo que compraste en este servidor", it: "Vedi cosa hai acquistato in questo server", pt: "Veja o que você comprou neste servidor", cs: "Zobraz své nákupy na tomto serveru" }],
  ["Learn how quickpay works", { pl: "Dowiedz się, jak działa quickpay", de: "Erfahre, wie quickpay funktioniert", fr: "Découvrir comment fonctionne quickpay", es: "Descubre cómo funciona quickpay", it: "Scopri come funziona quickpay", pt: "Saiba como o quickpay funciona", cs: "Zjisti, jak funguje quickpay" }],
  ["Get your quickpay dashboard link", { pl: "Odbierz link do panelu quickpay", de: "Link zu deinem quickpay-Dashboard", fr: "Obtenir le lien de votre tableau de bord quickpay", es: "Obtén el enlace a tu panel de quickpay", it: "Ottieni il link alla dashboard di quickpay", pt: "Receba o link do seu painel do quickpay", cs: "Získej odkaz na svůj panel quickpay" }],
  ["Unknown product", { pl: "Nieznany produkt", de: "Unbekanntes Produkt", fr: "Produit inconnu", es: "Producto desconocido", it: "Prodotto sconosciuto", pt: "Produto desconhecido", cs: "Neznámý produkt" }],
  ["This product is not on sale right now.", { pl: "Ten produkt nie jest teraz w sprzedaży.", de: "Dieses Produkt ist gerade nicht im Angebot.", fr: "Ce produit n'est pas en vente pour le moment.", es: "Este producto no está a la venta ahora mismo.", it: "Questo prodotto non è in vendita al momento.", pt: "Este produto não está à venda agora.", cs: "Tento produkt se teď neprodává." }],
  ["This server's shop is not linked to a seller account yet.", { pl: "Sklep tego serwera nie jest jeszcze połączony z kontem sprzedawcy.", de: "Der Shop dieses Servers ist noch mit keinem Verkäuferkonto verknüpft.", fr: "La boutique de ce serveur n'est pas encore liée à un compte vendeur.", es: "La tienda de este servidor todavía no está vinculada a una cuenta de vendedor.", it: "Il negozio di questo server non è ancora collegato a un account venditore.", pt: "A loja deste servidor ainda não está vinculada a uma conta de vendedor.", cs: "Obchod tohoto serveru zatím není propojený s účtem prodávajícího." }],
  ["This server's seller has not connected Stripe yet.", { pl: "Sprzedawca tego serwera nie podłączył jeszcze Stripe.", de: "Der Verkäufer dieses Servers hat Stripe noch nicht verbunden.", fr: "Le vendeur de ce serveur n'a pas encore connecté Stripe.", es: "El vendedor de este servidor todavía no ha conectado Stripe.", it: "Il venditore di questo server non ha ancora collegato Stripe.", pt: "O vendedor deste servidor ainda não conectou a Stripe.", cs: "Prodávající tohoto serveru ještě nepřipojil Stripe." }],
  ["This server's seller still has to finish Stripe setup.", { pl: "Sprzedawca tego serwera musi jeszcze dokończyć konfigurację Stripe.", de: "Der Verkäufer dieses Servers muss die Stripe-Einrichtung noch abschließen.", fr: "Le vendeur de ce serveur doit encore terminer la configuration de Stripe.", es: "El vendedor de este servidor todavía tiene que terminar la configuración de Stripe.", it: "Il venditore di questo server deve ancora completare la configurazione di Stripe.", pt: "O vendedor deste servidor ainda precisa concluir a configuração da Stripe.", cs: "Prodávající tohoto serveru musí ještě dokončit nastavení Stripe." }],
  ["This server cannot take payments yet", { pl: "Ten serwer nie może jeszcze przyjmować płatności", de: "Dieser Server kann noch keine Zahlungen annehmen", fr: "Ce serveur ne peut pas encore accepter de paiements", es: "Este servidor todavía no puede aceptar pagos", it: "Questo server non può ancora ricevere pagamenti", pt: "Este servidor ainda não pode receber pagamentos", cs: "Tento server zatím nemůže přijímat platby" }],
  ["Could not identify your Discord account.", { pl: "Nie udało się rozpoznać Twojego konta Discord.", de: "Dein Discord-Konto konnte nicht erkannt werden.", fr: "Impossible d'identifier votre compte Discord.", es: "No se pudo identificar tu cuenta de Discord.", it: "Impossibile identificare il tuo account Discord.", pt: "Não foi possível identificar sua conta do Discord.", cs: "Tvůj účet Discord se nepodařilo rozpoznat." }],
  ["You are starting checkouts too quickly. Try again in a minute.", { pl: "Zbyt szybko rozpoczynasz płatności. Spróbuj ponownie za minutę.", de: "Du startest Zahlungen zu schnell. Versuch es in einer Minute erneut.", fr: "Vous lancez des paiements trop rapidement. Réessayez dans une minute.", es: "Estás iniciando pagos demasiado rápido. Inténtalo de nuevo en un minuto.", it: "Stai avviando pagamenti troppo velocemente. Riprova tra un minuto.", pt: "Você está iniciando pagamentos rápido demais. Tente novamente em um minuto.", cs: "Zahajuješ platby příliš rychle. Zkus to znovu za minutu." }],
  ["Minimum order value is {amount}", { pl: "Minimalna wartość zamówienia to {amount}", de: "Der Mindestbestellwert beträgt {amount}", fr: "Le montant minimum de commande est de {amount}", es: "El importe mínimo del pedido es {amount}", it: "L'importo minimo dell'ordine è {amount}", pt: "O valor mínimo do pedido é {amount}", cs: "Minimální hodnota objednávky je {amount}" }],
  ["Could not start checkout", { pl: "Nie udało się rozpocząć płatności", de: "Die Zahlung konnte nicht gestartet werden", fr: "Impossible de lancer le paiement", es: "No se pudo iniciar el pago", it: "Impossibile avviare il pagamento", pt: "Não foi possível iniciar o pagamento", cs: "Platbu se nepodařilo zahájit" }],
  ["This server's payments changed just now. Run the command again.", { pl: "Płatności tego serwera właśnie się zmieniły. Użyj komendy ponownie.", de: "Die Zahlungen dieses Servers haben sich gerade geändert. Führe den Befehl erneut aus.", fr: "Les paiements de ce serveur viennent de changer. Relancez la commande.", es: "Los pagos de este servidor acaban de cambiar. Vuelve a usar el comando.", it: "I pagamenti di questo server sono appena cambiati. Usa di nuovo il comando.", pt: "Os pagamentos deste servidor acabaram de mudar. Use o comando de novo.", cs: "Platby tohoto serveru se právě změnily. Použij příkaz znovu." }],
  ["This product changed just now. Run the command again.", { pl: "Ten produkt właśnie się zmienił. Użyj komendy ponownie.", de: "Dieses Produkt hat sich gerade geändert. Führe den Befehl erneut aus.", fr: "Ce produit vient de changer. Relancez la commande.", es: "Este producto acaba de cambiar. Vuelve a usar el comando.", it: "Questo prodotto è appena cambiato. Usa di nuovo il comando.", pt: "Este produto acabou de mudar. Use o comando de novo.", cs: "Tento produkt se právě změnil. Použij příkaz znovu." }],
  ["That code is not valid.", { pl: "Ten kod jest nieprawidłowy.", de: "Dieser Code ist ungültig.", fr: "Ce code n'est pas valide.", es: "Ese código no es válido.", it: "Questo codice non è valido.", pt: "Esse código não é válido.", cs: "Tento kód není platný." }],
  ["You have too many unpaid checkouts open. Pay for one or wait for it to expire, then try again.", { pl: "Masz otwartych zbyt wiele nieopłaconych płatności. Opłać jedną albo poczekaj, aż wygaśnie, i spróbuj ponownie.", de: "Du hast zu viele offene, unbezahlte Zahlungen. Bezahle eine oder warte, bis sie abläuft, und versuch es dann erneut.", fr: "Vous avez trop de paiements non réglés en cours. Réglez-en un ou attendez qu'il expire, puis réessayez.", es: "Tienes demasiados pagos abiertos sin completar. Paga uno o espera a que caduque y vuelve a intentarlo.", it: "Hai troppi pagamenti aperti non completati. Pagane uno o attendi che scada, poi riprova.", pt: "Você tem pagamentos abertos demais sem pagar. Pague um ou espere expirar e tente novamente.", cs: "Máš otevřeno příliš mnoho nezaplacených plateb. Jednu zaplať nebo počkej, až vyprší, a zkus to znovu." }],
  ["That code has been used up.", { pl: "Ten kod został już wykorzystany.", de: "Dieser Code ist aufgebraucht.", fr: "Ce code a déjà été entièrement utilisé.", es: "Ese código ya se ha agotado.", it: "Questo codice è esaurito.", pt: "Esse código já foi esgotado.", cs: "Tento kód je už vyčerpaný." }],
  ["This product is sold out.", { pl: "Ten produkt jest wyprzedany.", de: "Dieses Produkt ist ausverkauft.", fr: "Ce produit est épuisé.", es: "Este producto está agotado.", it: "Questo prodotto è esaurito.", pt: "Este produto está esgotado.", cs: "Tento produkt je vyprodaný." }],
  ["You already own this product.", { pl: "Masz już ten produkt.", de: "Du besitzt dieses Produkt bereits.", fr: "Vous possédez déjà ce produit.", es: "Ya tienes este producto.", it: "Possiedi già questo prodotto.", pt: "Você já tem este produto.", cs: "Tento produkt už máš." }],
  ["You can buy this product at most {count} times.", { pl: "Możesz kupić ten produkt maksymalnie {count} razy.", de: "Du kannst dieses Produkt höchstens {count} Mal kaufen.", fr: "Vous pouvez acheter ce produit au maximum {count} fois.", es: "Puedes comprar este producto como máximo {count} veces.", it: "Puoi acquistare questo prodotto al massimo {count} volte.", pt: "Você pode comprar este produto no máximo {count} vezes.", cs: "Tento produkt můžeš koupit nejvýš {count}krát." }],
];

const PATTERNS = [
  [/^Minimum order value is (.+)$/, "Minimum order value is {amount}", (match) => ({ amount: match[1] })],
  [/^You can buy this product at most (\d+) times\.$/, "You can buy this product at most {count} times.", (match) => ({ count: match[1] })],
];

const STRINGS = {};
for (const [english, translations] of ROWS) {
  for (const [code, text] of Object.entries(translations)) {
    if (!STRINGS[code]) STRINGS[code] = {};
    STRINGS[code][english] = text;
  }
}

const PLURALS = new Map();

function pluralForm(code, count) {
  if (!PLURALS.has(code)) PLURALS.set(code, new Intl.PluralRules(code === "pt" ? "pt-BR" : code));
  return PLURALS.get(code).select(count);
}

function botLocale(value) {
  return typeof value === "string" && BOT_LOCALES.includes(value) ? value : "en";
}

function tr(locale, english, values = {}) {
  const code = botLocale(locale);
  let entry = STRINGS[code] ? STRINGS[code][english] : undefined;
  if (entry === undefined && code !== "en") entry = STRINGS.en ? STRINGS.en[english] : undefined;
  if (entry === undefined) entry = english;
  if (entry && typeof entry === "object") {
    const count = Number(values.count ?? 0);
    entry = entry[pluralForm(code, count)] ?? entry.other ?? english;
  }
  return String(entry).replace(/\{(\w+)\}/g, (match, name) => (values[name] === undefined ? match : String(values[name])));
}

function trKnown(locale, text) {
  const code = botLocale(locale);
  if (code === "en" || typeof text !== "string") return text;
  if (STRINGS[code] && typeof STRINGS[code][text] === "string") return STRINGS[code][text];
  for (const [pattern, key, values] of PATTERNS) {
    const match = pattern.exec(text);
    if (match) return tr(code, key, values(match));
  }
  return text;
}

function discordLocalizations(english) {
  const out = {};
  for (const [code, discord] of Object.entries(DISCORD_LOCALES)) {
    const text = STRINGS[code] ? STRINGS[code][english] : undefined;
    if (typeof text === "string") out[discord] = text;
  }
  return out;
}

function localeFromDiscord(value) {
  const tag = String(value ?? "");
  for (const [code, discord] of Object.entries(DISCORD_LOCALES)) if (tag === discord || tag.startsWith(`${code}-`) || tag === code) return code;
  return "en";
}

module.exports = {
  BOT_LOCALES,
  botLocale,
  tr,
  trKnown,
  discordLocalizations,
  localeFromDiscord,
};
