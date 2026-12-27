# The cloud: rented computers and graphics cards (optional)

You can make every film without this folder. Then your own computer draws, cuts and checks, and a film in 4K takes hours instead of minutes. Only one step cannot be done on an ordinary computer: the talking clips of the presenter need an NVIDIA card with 24 GB (`../presenter/README.md`). If you have such a card, you need nothing here.

| What | Tool | On our 4 cores | Rented | What it cost us |
|---|---|---|---|---|
| Talking clips | `fleet/fleet.py`, `vm/vm.py clips` | not possible | one piece (2.9 s of speech): H100 40 to 49 s, A100 78 s, A10 231 s | 0.09 to 0.32 dollars a piece |
| Draw a film in 4K | `farm/farm.py` | 2 to 3 hours | about 20 to 30 minutes | 1 to 1.40 dollars a film |
| Cut the presenter out | `cutfarm/cutfarm.py` | 25 minutes for 19 clips | 2.3 minutes | 0.10 dollars |
| Stills and checks while directing | `bench/bench.py` | 15 to 25 minutes a check | 1 to 2 minutes | about 0.60 dollars an hour for each 8 cores |
| Room on your disk | `away.sh`, `store.py` | | | 2 cents a month for each GB |

Prices and times are ours, from December 2026, in American dollars. Look up today's before you decide.

## What keeps it safe

- **Nothing is spent without `--go`.** Without it every tool says what it would do and what it costs at most.
- **A limit for each day**, in `news/config.json` (`limit_a_day`, 20 dollars unless you change it; `null` for none). Every order goes into one money book before anything is rented, with the most it can cost. `money/guard.py today` shows it.
- **Every machine ends itself.** A watchdog on the machine gives it back to Azure when its minutes are over, its work is done, nothing happens, or its program has died. The tool here deletes it, looks that nothing is left, and books the real cost. A machine that is only shut down from inside is still paid for; ours are "deallocated", then deleted.
- **One look, one button.** `python3 news/cloud/cloud.py running` asks Azure itself what is rented at this moment. `cloud.py down` ends everything. **Look at the end of every day.**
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
     "azure": {
       "subscription": "", "group": "<group>", "storage": "<storage>", "container": "media",
       "region": "southcentralus",
       "farms": {"farm": "southcentralus", "farm2": "centralus", "farm3": "westus3"},
       "gpu_regions": ["southcentralus"]
     },
     "databricks": {"host": ""}
   }
   ```

   Only `group` and `storage` must be filled in. `farms` are groups of drawing computers, one a region: with three, three films are drawn at the same time. Two more fields exist: `azure.bill_groups` (other resource groups whose bill belongs to the films) and `pack` (more folders that a drawing computer needs).
4. `python3 news/cloud/cloud.py check` says what is missing and how many processor cores Azure allows you. A new account often has 10 in a region; four drawing computers need 32, the A100 needs 24 of its own family (`StandardNCADSA100v4`). Ask for more in the Azure portal under "Quotas". That is free.
5. `python3 news/cloud/vm/vm.py prep` makes the network and one identity in every region. Free. Azure needs some minutes until the new rights work everywhere.
6. If you like, `az provider register -n Microsoft.DevTestLab`: then Azure itself switches each machine off at a fixed time too, even if everything else fails.
7. `python3 news/cloud/vm/vm.py rehearse --go`: the whole way once with a tiny machine, about 2 cents.

## The talking clips

    python3 news/presenter/make.py order <work> [<work> ...] <orders>      what the card needs, in one folder
    python3 news/cloud/fleet/fleet.py <orders>                             the plan: minutes, dollars
    python3 news/cloud/fleet/fleet.py <orders> --go                        SPENDS; called again it goes on
    python3 news/presenter/make.py take <orders>-clips <work> [<work> ...]

Two ways to a card:

- **An A100 of your own in Azure** (`--on azure`, the same as `vm/vm.py clips <orders> --go`). You need the quota. Often no A100 is free; the tool then asks region after region for an hour (`--hunt 58`), which costs nothing.
- **Cards by the second from Azure Databricks** (`--on databricks`), several at once: `--cards 3 --card H100`. Once: `az databricks workspace create -g <group> -n <name> -l eastus2 --sku premium`, its address into `databricks.host`, then `python3 news/cloud/dbx/dbx.py me`, `dbx.py catalogs`, `dbx.py mkvolume <catalog>`. Serverless graphics cards must be offered in your region. H100 cards often have a queue; waiting is free, and a card that is no longer needed is called off.

The very first start loads the open models from their makers' pages (95 GB, 40 to 60 minutes) and keeps them, 56 GB; use `--minutes 120`. It needs 120 GB of memory: the A100 machine has that, an A10 may not. Any other provider works as well, by hand: `../presenter/gpu/setup.sh` and `start.sh` need nothing from this folder.

## Drawing, cutting, checking

    python3 news/cloud/farm/farm.py run --shop w1 kit my-film en te                       the plan
    python3 news/cloud/farm/farm.py run --go --budget 3 --shop w1 kit my-film en te       SPENDS
    news/cloud/farm/next.sh farm2 w1 3 90 my-film en te --go                              the same, waiting in line for a group
    python3 news/cloud/cutfarm/cutfarm.py run <set> w1 <work>:my-film:en [--go]
    python3 news/cloud/bench/bench.py up --cores 16 --hours 4 --go
    news/cloud/bench/kitr w1 check my-film en                                             in place of node news/kit/kit.mjs check
    python3 news/cloud/bench/bench.py longer 3 [--go]      three hours from now on, not less; without --go only the price
    python3 news/cloud/bench/bench.py down

`w1` is a workshop, a folder of `news/work`. After the farm the kit joins the pieces, adds the sound and checks the film; `farm.py` prints the command. `farm/tests/real_proof.py` shows, free and on your own computer, whether a rented computer would draw your film exactly like yours.

Do not change the film or the kit while its pieces are drawn: pieces of the old state come back marked as old. Do not start the bench in a region where a drawing group is at work: they share the same cores.

## Making room

    news/cloud/away.sh clips <set>                    raw clips of finished works -> your storage
    news/cloud/away.sh host w1 my-film en             cut-out pictures of a finished film -> your storage
    news/cloud/away.sh back host w1 my-film en        and back

A file leaves your computer only when the storage has it with the same size and checksum.

## The money book

    python3 news/cloud/cloud.py cost                  today, and Azure's own bill of today and yesterday
    python3 news/cloud/money/guard.py today|rest|bill
    python3 news/cloud/money/guard.py allow 60 --day 2027-01-15 --why "three films"      one day may cost more
    python3 news/cloud/money/own.py [day]             what each kind of work cost

The book lies in your storage, so two computers cannot both spend the last dollars of a day. Azure's own numbers come some hours later and are final after about a day; when they know more than the book, the difference counts too. The voice (ElevenLabs) is not in this book.

## When something goes wrong

- **"!!! NOT DELETED", or a program was killed:** give the same command again, it goes on where it was; nothing is paid twice. Or `cloud.py down`. If that fails, open the Azure portal, your group, and delete everything whose name begins with `vm-`.
- **"is past its time and not booked":** the message names the command. `cloud.py down` settles all of them.
- **"no free machine", "no cores left":** nothing was paid. Another region, another hour, or fewer machines.
- **"draws other pictures than your own computer":** the machine got no work. Look at the number in the message; the limit is `DIFFER` in `farm.py`.
- **A fresh computer says nothing for minutes:** that is Azure; some get their network after 1 to 3 minutes. The tools order one more and go on.

## The files

- `settings.py` reads your settings; `cloud.py` looks at everything.
- `money/`: `guard.py` decides, `books.py` shares the book, `fetch.py` and `report.py` read Azure's bill.
- `vm/`: `vm.py` (one machine from order to deletion), `infra.json` (what Azure makes), `agent.py` and `watchdog.py` (they run on the machine).
- `dbx/`: `dbx.py`, and `worker.py` and `launch.py` (they run on the card).
- `fleet/`: `fleet.py`, and `card.sh` and `feed.py` (they run on the card).
- `farm/`, `cutfarm/`, `bench/`: each program is also the one that runs on the rented computer.
- What the tools remember lies in `news/work/cloud/`, which git never sees.

## Tests

All free, without any account; Azure, Databricks, the storage and the model are stand-ins on your own computer. Linux; those of the farm need root.

    cd news/cloud
    python3 money/tests/test_guard.py        python3 vm/tests/test_vm.py
    python3 fleet/tests/test_fleet.py        python3 fleet/tests/test_azure.py
    python3 farm/tests/test_farm.py          python3 farm/tests/test_hard.py
    python3 cutfarm/tests/test_cutfarm.py    python3 bench/tests/test_bench.py
    python3 tests/test_away.py

On a very busy computer single tests can miss their time; run those again by name.

We used these tools for real films every day in December 2026; this cleaned-up form was tested with the stand-ins, and its drawing and cutting in the closed folder of a rented computer gave the very same pictures; it has not yet run in a real account. So begin with `rehearse`, then one short film.
