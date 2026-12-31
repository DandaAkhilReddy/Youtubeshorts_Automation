#!/usr/bin/env python3
"""settings.py: everything the tools of news/cloud know about YOUR account. They ask here, none of them has a name of its own.

It comes from news/config.json, the part "cloud" (see news/cloud/README.md for every field):

    "cloud": {
      "limit_a_day": 20,                          dollars for one UTC day; more is refused (null: no limit)
      "limit_a_month": 300,                       dollars for one calendar month (null or left out: no limit)
      "pace": true,                               only with a limit for the month: the money is spread over its days, so
                                                  that it cannot be gone before the month is over
      "pack": [],                                 more folders or files that a rented computer needs to draw
      "azure": {
        "subscription": "",                       empty: the one the az tool is signed in to
        "group": "", "storage": "", "container": "media",
        "region": "southcentralus",               where your storage stands, and the graphics card, the bench and the first
                                                  group of computers: beside the storage no traffic is paid
        "farms": {"farm": "southcentralus", "farm2": "centralus"},      groups of drawing computers, one a region
        "gpu_regions": ["southcentralus"],        where a free graphics card is looked for
        "not_offered": {"eastus2": ["Standard_F8s_v2"]},      sizes that Azure does not offer you in a region
        "bill_groups": []                         more resource groups whose bill belongs to the films
      },
      "databricks": {"host": ""}
    }

What the tools remember (what runs, the money book, logs) lies in WORK/cloud/, which git never sees.
  python3 settings.py          says what is filled in and what is missing. Free, asks nobody
"""
import json
import os
import re
import shutil
import sys

HERE = os.path.dirname(os.path.abspath(__file__))
sys.path.insert(0, os.path.join(os.path.dirname(HERE), 'tools'))
import where  # noqa: E402

E = os.environ
CLOUD = json.loads(E['NEWS_CLOUD']) if E.get('NEWS_CLOUD') else (where.CONFIG.get('cloud') or {})  # NEWS_CLOUD: tests
AZURE = CLOUD.get('azure') or {}
SUBSCRIPTION = AZURE.get('subscription') or ''
GROUP = AZURE.get('group') or ''
STORAGE = AZURE.get('storage') or ''
CONTAINER = AZURE.get('container') or 'media'
REGION = AZURE.get('region') or 'southcentralus'
FARMS = AZURE.get('farms') or {'farm': REGION}
GPU_REGIONS = AZURE.get('gpu_regions') or [REGION]
REGIONS = list(dict.fromkeys([REGION, *FARMS.values()]))
NOT_OFFERED = AZURE.get('not_offered') or {}
BILL_GROUPS = AZURE.get('bill_groups') or []
DATABRICKS = ((CLOUD.get('databricks') or {}).get('host') or '').rstrip('/')
if DATABRICKS and '://' not in DATABRICKS:
    DATABRICKS = 'https://' + DATABRICKS
LIMIT = CLOUD.get('limit_a_day', 20)
MONTH = CLOUD.get('limit_a_month')
PACE = CLOUD.get('pace', True) is not False
PACK = CLOUD.get('pack') or []
AZ = E.get('AZ') or shutil.which('az') or 'az'
STATE = E.get('NEWS_CLOUD_STATE') or os.path.join(where.WORK, 'cloud')
MONEY = os.path.join(STATE, 'money')

HOW = {
    'group': (
        'a resource group: everything rented is made in it, so that one look shows what still costs money',
        'az group create -n <group> -l ' + REGION,
    ),
    'storage': (
        'a storage account: films travel through it, and the money book lies there',
        f'az storage account create -g <group> -n <name: 3 to 24 small letters and numbers> -l {REGION} --sku Standard_LRS'
        ' --allow-blob-public-access false\n'
        f'      az storage container create --account-name <name> -n {CONTAINER} --auth-mode login\n'
        '      az role assignment create --role "Storage Blob Data Contributor" --assignee <your sign-in name>'
        ' --scope $(az storage account show -g <group> -n <name> --query id -o tsv)',
    ),
}


def folder(name):
    """a folder of the tools' own memory, made when it is needed"""
    p = os.path.join(STATE, name)
    os.makedirs(p, exist_ok=True)
    return p


def missing():
    """what must be filled in before anything can be rented in Azure, with the command that makes it"""
    out = []
    if not (os.path.exists(AZ) or shutil.which(AZ)):
        out.append(
            'the az tool is not installed: https://learn.microsoft.com/cli/azure/install-azure-cli, then: az login'
        )
    for name, value in (('group', GROUP), ('storage', STORAGE)):
        if not value:
            what, how = HOW[name]
            out.append(f'cloud.azure.{name} is empty in news/config.json. It is {what}. To make one:\n      {how}')
    bad = [g for g in FARMS if not re.fullmatch(r'farm[a-z0-9]*', g)]
    if bad:
        out.append(f'cloud.azure.farms: a group is called farm, farm2, farmeast ... , not {", ".join(bad)}')
    return out


def need_azure():
    """stops with plain words when the account is not described yet"""
    out = missing()
    if out:
        sys.exit(
            'This needs your own Azure account (news/cloud/README.md, "Before the first time"):\n  - '
            + '\n  - '.join(out)
            + '\nNothing was started.'
        )


def need_databricks():
    if not DATABRICKS:
        sys.exit(
            'This needs an Azure Databricks workspace with serverless graphics cards: put its address (from the browser, '
            'https://adb-....azuredatabricks.net) into news/config.json, cloud.databricks.host. '
            'To make one: az databricks workspace create -g <group> -n <name> -l eastus2 --sku premium. Nothing was started.'
        )
    if not (os.path.exists(AZ) or shutil.which(AZ)):
        sys.exit('the az tool is not installed: https://learn.microsoft.com/cli/azure/install-azure-cli, then: az login')


if __name__ == '__main__':
    print(f'memory of the cloud tools: {STATE}')
    print(
        f'limit for one UTC day: {"none" if LIMIT is None else f"{LIMIT} dollars"}; for a month: '
        + ('none' if MONTH is None else f'{MONTH} dollars' + (', spread over its days' if PACE else ''))
    )
    print(f'regions: {", ".join(REGIONS)}; drawing groups: {", ".join(f"{g} in {r}" for g, r in FARMS.items())}')
    print('Databricks: ' + ('filled in' if DATABRICKS else 'not filled in (only for graphics cards by the second)'))
    out = missing()
    print('Azure: ' + ('filled in' if not out else 'not ready:\n  - ' + '\n  - '.join(out)))
