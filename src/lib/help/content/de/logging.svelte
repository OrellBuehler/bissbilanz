<script lang="ts">
	import HelpShot from '$lib/components/help/HelpShot.svelte';
</script>

<h2>Einen Eintrag hinzufügen</h2>
<p>
	Tippe auf das Plus neben einer Mahlzeit oder überall sonst auf <strong>Essen erfassen</strong>.
	Zuerst siehst du, was du zuletzt erfasst hast, denn die meisten von uns essen immer wieder
	dasselbe.
</p>

<HelpShot
	name="log-food"
	alt="Essen erfassen mit Suche, Tabs, Vorschlägen und zuletzt erfassten Lebensmitteln"
	marks={['meal', 'more', 'search', 'scan', 'tabs', 'fits', 'add']}
>
	<li><strong>Mahlzeit.</strong> Tippe darauf, um eine andere zu wählen.</li>
	<li>
		<strong>Weitere Wege zum Erfassen.</strong> Ein Schnelleintrag, ein anderer Tag oder ein Foto
		für deinen <a href="/help/ai-assistant">KI-Assistenten</a>.
	</li>
	<li>
		<strong>Suche.</strong> Durchsucht deine eigenen Lebensmittel nach Name, Marke oder Label und danach
		die Lebensmitteldatenbanken.
	</li>
	<li>
		<strong>Scannen.</strong> Liest einen Barcode, siehe <a href="/help/scanning">Scannen</a>.
	</li>
	<li>
		<strong>Tabs.</strong> Was du kürzlich erfasst hast, deine Favoriten, alle Lebensmittel oder deine
		Rezepte.
	</li>
	<li>
		<strong>Was noch passt.</strong> Bis zu drei deiner Lebensmittel und Rezepte, die in die heute noch
		übrigen Kalorien passen, jeweils mit der passenden Menge und dem Makro, dem sie am meisten helfen.
	</li>
	<li><strong>Plus.</strong> Erfasst sofort eine Portion.</li>
</HelpShot>

<h3>Die Menge wählen</h3>
<p>Tippe auf das Lebensmittel statt auf das Plus, um zu wählen, wie viel du davon hattest.</p>

<HelpShot
	name="log-amount"
	alt="Ein Lebensmittel beim Erfassen, aufgeklappt für die Menge"
	marks={['amount']}
>
	<li>
		<strong>Menge.</strong> Minus und Plus gehen in halben Portionen, oder du tippst auf die Zahl und
		gibst sie ein. Die Schaltfläche daneben zeigt, wie viel das ist, und die Zeile darunter, was danach
		für heute bleibt. Tippe auf die Uhrzeit, um zu ändern, wann du gegessen hast.
	</li>
</HelpShot>

<h3>Was du nicht speichern willst</h3>
<p>
	Für ein Essen im Restaurant wählst du unter «Weitere Wege zum Erfassen» den
	<strong>Schnelleintrag</strong>. Gib Kalorien und Makros ein, oder nur einen Namen und eine
	Schätzung. Es wird erfasst, ohne dass ein Lebensmittel entsteht.
</p>

<h2>Einträge bearbeiten und löschen</h2>
<p>Tippe auf einen erfassten Eintrag, um ihn zu öffnen.</p>

<HelpShot
	name="edit-entry"
	alt="Ein erfasster Eintrag, zum Bearbeiten geöffnet"
	marks={['delete', 'details', 'amount', 'save']}
>
	<li><strong>Löschen.</strong> Entfernt den Eintrag aus dem Tag.</li>
	<li><strong>Mahlzeit, Datum und Uhrzeit.</strong> Ändere sie, um den Eintrag zu verschieben.</li>
	<li><strong>Menge.</strong> Korrigiert, wie viel es war.</li>
	<li><strong>Speichern.</strong> Übernimmt deine Änderungen.</li>
</HelpShot>

<h2>Einen Tag kopieren</h2>
<p>
	Isst du wieder dasselbe wie vor ein paar Tagen? Öffne im <strong>Verlauf</strong> den Tag, den du
	füllen willst, dann <strong>Weitere Aktionen › Von einem anderen Tag kopieren</strong>, und wähle
	den Tag, den du kopierst. In der Android-App steht <strong>Von gestern kopieren</strong> oben auf der
	Seite eines Tages. Die Einträge kommen zu den vorhandenen dazu, überschrieben wird nichts.
</p>

<h2>Erinnerungen</h2>
<p>
	Einstellungen › <strong>Erinnerungen</strong> erinnert dich an eine Mahlzeit, dein Gewicht oder deinen
	Schlaf, an den Tagen und zu der Uhrzeit, die du wählst.
</p>

<h2>Favoriten</h2>
<p>
	Tippe bei einem Lebensmittel oder Rezept auf das Herz, um es zum Favoriten zu machen. Favoriten
	haben beim Erfassen einen eigenen Tab, eine eigene Seite und einen Bereich auf Heute, der mit
	einem Tipp erfasst. In den Einstellungen legst du fest, ob ein Favorit nach der Tageszeit einer
	Mahlzeit zugeordnet wird oder ob du jedes Mal gefragt wirst.
</p>

<h2>Bewertungen</h2>
<p>
	Gib einem Lebensmittel oder Rezept auf seiner Seite einen bis fünf Sterne und auf Wunsch eine
	Notiz: praktisch für Fertiggerichte, die du wieder bestellen willst oder eben nicht. Tippe noch
	einmal auf denselben Stern, um die Sterne zu löschen, oder auf <strong>Entfernen</strong>, um
	Sterne und Notiz zu löschen. Der Tab <strong>Bewertet</strong> unter Lebensmittel zeigt alles
	Bewertete, das Beste zuerst. Sobald du etwas bewertet hast, fragt die Seite Heute höchstens einmal
	am Tag, wie die grösste noch unbewertete Mahlzeit von gestern war. Willst du das nicht, schalte
	<strong>Wie war’s?</strong> im <a href="/help/getting-started#layout">Dashboard-Layout</a> aus.
</p>
