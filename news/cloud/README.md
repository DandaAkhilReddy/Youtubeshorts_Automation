# The cloud: rented computers and graphics cards (optional)

You can make every film without this folder. Then your own computer draws, cuts and checks, and a film in 4K takes hours instead of minutes. Only one step cannot be done on an ordinary computer: the talking clips of the presenter need an NVIDIA card with 24 GB (`../presenter/README.md`). If you have such a card, you need nothing here.

| What | Tool | On our 4 cores | Rented | What it cost us |
|---|---|---|---|---|
| Talking clips | `fleet/fleet.py`, `vm/vm.py clips` | not possible | one piece (2.9 s of speech): H100 40 to 64 s, A100 79 s, A10 231 s | 0.10 dollars a piece with everything on a big card, 0.32 on an A10; every start of a card 0.40 to 0.50 |
| Draw a film in 4K | `farm/farm.py` | 2 to 3 hours | two films of 81 and 89 seconds together: 15 to 20 minutes | 1.30 to 1.50 dollars for the two; one repaired part 0.24 |
| Cut the presenter out | `cutfarm/cutfarm.py` | 25 minutes for 19 clips | 2.3 minutes | 0.10 dollars |
| Stills and checks while directing | `bench/bench.py` | 15 to 25 minutes a check | 1 to 2 minutes; 6 stills in 6 s | about 0.65 dollars an hour for each 8 cores |
| Paint effects ([../vfx](../vfx/README.md)) | `bench/bench.py`, `kitr ... vfx` | 1.6 s a picture: hours for a day of films | 2 to 3 pictures a second on 8 cores | the same computers |
| Room on your disk | `away.sh`, `offload.py`, `store.py` | | | 2 cents a month for each GB |

Prices and times are ours, from December 2026, in American dollars. Look up today's before you decide.

**A whole day.** Six films (three stories in two languages, 75 seconds each, the presenter 40 % of the time, 30 to 45 seconds of effects in each) cost us about 18 dollars: about 9 for the card, 2.50 for the bench, 0.50 for cutting, 3 for drawing with all repairs, 2 for traffic, 1 for storage, disks and addresses. `python3 news/cloud/cloud.py fits` reckons it for your numbers.

## What keeps it safe

- **Nothing is spent without `--go`.** Without it every tool says what it would do and what it costs at most.
- **A limit for each day and for each month**, in `news/config.json` (`limit_a_day`, 20 dollars unless you change it; `limit_a_month`, none unless you write one; `null` for none). Every order goes into one money book before anything is rented, with the most it can cost. `money/guard.py today` shows it. With a limit for the month there is also a **pace**: the sum may not run ahead of the days, so the money cannot be gone before the month is over.
- **Every machine ends itself.** A watchdog on the machine gives it back to Azure when its minutes are over, its work is done, nothing happens, or its program has died. The tool here deletes it, looks that nothing is left, and books the real cost. A machine that is only shut down from inside is still paid for; ours are "deallocated", then deleted.
- **One look, one button.** `python3 news/cloud/cloud.py running` asks Azure itself what is rented at this moment. `cloud.py down` ends everything, also a `fleet.py` that still asks for a card. **A person looks at the end of every day whether something is still rented.** No program here can promise that for you.
- **A forgotten machine stops every new order** until it is ended and booked.
- **No key in any file.** You sign in with the `az` tool; tokens stay in memory. Nobody can sign in to a rented machine.
- **Faces and voices** travel closed with a key of the run (AES-256) to the drawing, cutting and checking computers, and are deleted at the end. For the graphics card the pictures and voices lie unencrypted in your own private storage or volume.

## Before the first time (30 minutes, free)

You need an Azure account. For the farm, the bench and the cut-outs also Linux on an ordinary x86-64 computer (or WSL): they take the very programs of your computer along, so that the pictures are the same.

1. Install the [az tool](https://learn.microsoft.com/cli/azure/install-azure-cli), then `az login`.
2. Make a resource group and a storage account. In the group lies everything that is rented, so take a new one:

       az group create -n <group> -l southcentralus
       az storage account create -g <group> -n <storage> -l southcentralus --sku Standard_LRS --allow-blob-public-access false
       az storage container create --account-name <storage> -n media --auth-mode login
       az role assignment create --role "Storage Blob Data Contributor" --assignee <your sign-in name> \
         --scope $(az storage account show -g <group> -n <storage> --query id -o tsv)

   Your account must be allowed to give roles in that group ("Owner", or "Contributor" with "User Access Administrator").
3. Write both names into `news/config.json`:

   ```json
   "cloud": {
     "limit_a_day": 20,
     "limit_a_month": 300,
     "azure": {
       "subscription": "", "group": "<group>", "storage": "<storage>", "container": "media",
       "region": "southcentralus",
       "farms": {"farm": "southcentralus", "farm2": "centralus", "farm3": "westus3"},
       "gpu_regions": ["southcentralus"]
     },
     "databricks": {"host": ""}
   }
   ```

   Only `group` and `storage` must be filled in. `farms` are groups of drawing computers, one a region: with three, three films are drawn at the same time. **Put the storage, `region` and the first group into the same region**: between regions every gigabyte is paid. More fields: `pace` (`false`: the month is not spread over its days), `azure.not_offered` (sizes that Azure does not offer you in a region), `azure.bill_groups` (other resource groups whose bill belongs to the films) and `pack` (more folders that a drawing computer needs).
4. `python3 news/cloud/cloud.py check` says what is missing and how many processor cores Azure allows you. A new account often has 10 in a region; four drawing computers need 32, the A100 needs 24 of its own family (`StandardNCADSA100v4`). Ask for more in the Azure portal under "Quotas". That is free. After step 5 it also asks whether Azure would take an order from this sign-in: some accounts may read with a simple one, but order only after a second factor. Ask before a long day (`vm/vm.py ask`, free), not when the first card is needed.
5. `python3 news/cloud/vm/vm.py prep` makes the network and one identity in every region. Free. Azure needs some minutes until the new rights work everywhere.
6. If you like, `az provider register -n Microsoft.DevTestLab`: then Azure itself switches each machine off at a fixed time too, even if everything else fails.
7. `python3 news/cloud/vm/vm.py rehearse --go`: the whole way once with a tiny machine, about 2 cents.

## The talking clips

    python3 news/presenter/make.py order <work> [<work> ...] <orders>      what the card needs, in one folder
    python3 news/cloud/fleet/fleet.py <orders>                             the plan: minutes, dollars
    python3 news/cloud/fleet/fleet.py <orders> --go                        SPENDS; called again it goes on
    python3 news/presenter/make.py take <orders>-clips <work> [<work> ...]

Two kinds of cards:

- **An A100 of your own in Azure** (`--on azure`, the same as `vm/vm.py clips <orders> --go`). You need the quota. Often no A100 is free; the tool then asks region after region for an hour (`--hunt 58`), which costs nothing.
- **Cards by the second from Azure Databricks** (`--on databricks`). Once: `az databricks workspace create -g <group> -n <name> -l eastus2 --sku premium`, its address into `databricks.host`, then `python3 news/cloud/dbx/dbx.py me`, `dbx.py catalogs`, `dbx.py mkvolume <catalog>`. Serverless graphics cards must be offered in your region. H100 cards often have a queue of minutes or hours; waiting is free, and a card that is no longer needed is called off.

**When no card is to be had, ask for both kinds at once:** `fleet.py <orders> --on both --go`. Whichever comes first makes all clips, the other order is called off; an order that ends without a card is given again, six hours long. It takes one card (`--cards` is for Databricks alone). Both orders stand in the money book while they wait, so today's limit has to hold both.

**One card for the whole day.** Every start costs 0.40 to 0.50 dollars and a new wait. So the first story that is recorded orders the card with enough minutes for all of them (`cloud.py fits` says how many), and the others follow behind it:

    python3 news/cloud/fleet/fleet.py <orders-1> --go --minutes 95 --wait 5
    python3 news/cloud/fleet/fleet.py --next <orders-2>                    free: a further order for the card that is at work
    python3 news/cloud/fleet/fleet.py --ready <orders-1>                   waits until the clips of story 1 are here

`--next` says how much still fits into the card's minutes, or why not. `--wait 5`: with its work done the card waits five minutes for a further order; more is dearer than a new start. The clips come order by order, so the film of the first story goes on while the card makes the next one. Several cards at once (`--cards 3`, Databricks) are quicker and cost a start each.

The very first start loads the open models from their makers' pages (95 GB, 40 to 60 minutes) and keeps them, 56 GB; use `--minutes 120`. It needs 120 GB of memory: the A100 machine has that, an A10 may not. Any other provider works as well, by hand: `../presenter/gpu/setup.sh` and `start.sh` need nothing from this folder.

## Drawing, cutting, checking

    python3 news/cloud/farm/farm.py run --shop w1 kit my-film en te                       the plan
    python3 news/cloud/farm/farm.py run --go --budget 3 --shop w1 kit my-film en te       SPENDS
    news/cloud/farm/next.sh farm2 w1 3 90 my-film en te --go                              the same, waiting in line for a group
    python3 news/cloud/cutfarm/cutfarm.py run <set> w1 <work>:my-film:en [--go]
    python3 news/cloud/bench/bench.py up --cores 8 --hours 3 --go
    news/cloud/bench/kitr w1 check my-film en                                             in place of node news/kit/kit.mjs check
    news/cloud/bench/kitr w1 vfx draw my-film hook en                                     in place of news/vfx/run.py draw
    python3 news/cloud/bench/bench.py longer 3 [--go]      three hours from now on, not less; without --go only the price
    python3 news/cloud/bench/bench.py down

`w1` is a workshop, a folder of `news/work`. After the farm the kit joins the pieces, adds the sound and checks the film; `farm.py` prints the command. `farm/tests/real_proof.py` shows, free and on your own computer, whether a rented computer would draw your film exactly like yours.

8 cores are enough for the directors of three stories; take 16 while the effects of two or three films are painted (`up --cores 16 --go` while it runs). It ends by itself after 20 minutes without work, and `up` brings it back. Every command that runs there gives the same files as here; `kitr` says in one line when the bench could not do something and does it on your computer.

The pieces without the presenter can be drawn while the clips are still being made: `node news/kit/kit.mjs render <film> <language> --uhd --status` names the pieces, `farm.py run ... kit:<ids> my-film en` draws only those. Draw a film once: what can be found on stills is found and repaired before.

Do not change the film or the kit while its pieces are drawn: pieces of the old state come back marked as old. Do not start the bench in a region where a drawing group is at work: they share the same cores.

## Making room

    news/cloud/away.sh clips <set>                    raw clips of finished works -> your storage
    news/cloud/away.sh host w1 my-film en             cut-out pictures of a finished film -> your storage
    news/cloud/away.sh back host w1 my-film en        and back
    news/cloud/away.sh rest w1 my-film                drawn 4K pieces of a joined film: fast memory -> disk, free
    python3 news/cloud/offload.py files days/<date>/<story> [--go]      pictures and clips of 20 kB and more of a finished story

A file leaves your computer only after it was read once more and the storage has it with the same size and checksum.

**Everything to a second place, every evening**, so that a broken computer costs you nothing:

    python3 news/cloud/offload.py list news/work/all.tsv                  what another computer would need; never a key
    python3 news/cloud/store.py put news/work/all.tsv 24                  only what is new; 24 files at the same time
    python3 news/cloud/store.py check news/work/all.tsv quick             0 not equal
    python3 news/cloud/store.py get work news/work                        on the new computer: everything back

`store.py` remembers the checksum of every file that was not touched since, so the second evening takes minutes. `check` without `quick` reads every file again; before you delete something by hand, use that one. The storage then holds faces and voices: keep it private.

## The money book

    python3 news/cloud/cloud.py cost                  today, and Azure's own bill of this month: call it every morning
    python3 news/cloud/cloud.py fits [6 75]           do 6 films of 75 seconds fit today, and what to leave out first
    python3 news/cloud/cloud.py fits can 2 4          may 2 dollars be spent now, with 4 films still to be drawn?
    python3 news/cloud/money/guard.py today|rest|bill
    python3 news/cloud/money/guard.py allow 60 --day 2027-01-15 --why "three films"      one day may cost more
    python3 news/cloud/money/guard.py allow 350 --month 2026-05 --why "a second language"      one month may cost more
    python3 news/cloud/money/own.py [day]             what each kind of work cost

The book lies in your storage, so two computers cannot both spend the last dollars of a day. Azure's own numbers come some hours later and are final after about a day; when they know more than the book, the difference counts too. A sixtieth of the month's limit (5 of 300) is never planned, because the last days are not on the bill yet. The voice (ElevenLabs) is not in this book.

## When something goes wrong

- **"!!! NOT DELETED", or a program was killed:** give the same command again, it goes on where it was; nothing is paid twice. Or `cloud.py down`. If that fails, open the Azure portal, your group, and delete everything whose name begins with `vm-`.
- **"is past its time and not booked":** the message names the command. `cloud.py down` settles all of them.
- **"no free machine", "no cores left":** nothing was paid. Another region, another hour, or fewer machines; for a card `--on both`.
- **"NO ORDER IS POSSIBLE NOW", "AADSTS50076":** Azure wants a sign-in with a second factor before it lets you rent: `az login`.
- **Every call of the bench ends with "it runs on this computer":** read the line, it names the file that is missing over there; `bench.py restart` makes the list of the programs anew, the computers stay. Ours once failed a whole day because Python had moved, and nobody read that line.
- **"NOT ORDERED" after `--next`:** the reason stands behind it. Mostly the card has too few minutes left, or is being switched off: then a first order, `--go`.
- **"draws other pictures than your own computer":** the machine got no work. Look at the number in the message; the limit is `DIFFER` in `farm.py`.
- **A fresh computer says nothing for minutes:** that is Azure; some get their network after 1 to 3 minutes. The tools order one more and go on.

## The files

- `settings.py` reads your settings; `cloud.py` looks at everything.
- `money/`: `guard.py` decides, `books.py` shares the book, `budget.py` looks ahead, `fetch.py` and `report.py` read Azure's bill.
- `vm/`: `vm.py` (one machine from order to deletion), `infra.json` (what Azure makes), `agent.py` and `watchdog.py` (they run on the machine).
- `dbx/`: `dbx.py`, and `worker.py` and `launch.py` (they run on the card).
- `fleet/`: `fleet.py`, and `card.sh` and `feed.py` (they run on the card).
- `farm/`, `cutfarm/`, `bench/`: each program is also the one that runs on the rented computer.
- What the tools remember lies in `news/work/cloud/`, which git never sees.

## Tests

All free, without any account; Azure, Databricks, the storage and the model are stand-ins on your own computer. Linux; those of the farm need root.

    cd news/cloud
    python3 money/tests/test_guard.py        python3 money/tests/test_budget.py
    python3 vm/tests/test_vm.py
    python3 fleet/tests/test_fleet.py        python3 fleet/tests/test_azure.py
    python3 farm/tests/test_farm.py          python3 farm/tests/test_hard.py
    python3 cutfarm/tests/test_cutfarm.py    python3 bench/tests/test_bench.py
    python3 tests/test_away.py

The temporary folder must lie on a real disk (`TMPDIR`, usually `/tmp`), not in `/dev/shm`: every drawing computer has that one for itself. On a very busy computer single tests can miss their time; run those again by name.

We used these tools for real films every day in December 2026. This cleaned-up form was tested with the stand-ins, and its drawing, cutting and painting in the closed folder of a rented computer gave the very same pictures; it has not yet run in a real account. So begin with `rehearse`, then one short film.
