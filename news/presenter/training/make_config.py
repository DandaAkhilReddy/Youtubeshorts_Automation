#!/usr/bin/env python3
"""make_config.py <folder>: writes the settings of both trainings for SimpleTuner: config-look.json, config-mouth.json and
data-look.json, data-mouth.json. run.sh calls it on the machine with the card.

After SimpleTuner's own example infinitetalk/single-14b-480p (github.com/bghira/SimpleTuner, AGPL-3.0: it is installed as a
program and used as it is, nothing of its code is here).

mouth   only the layers through which the voice moves the face, from real videos of the person. Its strength can be chosen
        later, zero is possible, and the look of the face cannot change by it
look    the layers for picture and text, only from the best finished clips: "all clips like the best ones"
        a: 7 points and more (three times an epoch), b: 6.5 (twice), c: 6 (once)
"""

import json
import sys

LOOK = [f'attn{n}.to_{x}' for n in (1, 2) for x in ('q', 'k', 'v', 'out.0')]
MOUTH = ['audio_cross_attn.q_linear', 'audio_cross_attn.kv_linear', 'audio_cross_attn.proj']
BASE = {
    'model_family': 'infinitetalk',
    'model_flavour': 'single-14b-480p',
    'model_type': 'lora',
    'pretrained_model_name_or_path': 'Wan-AI/Wan2.1-I2V-14B-480P-Diffusers',
    'lora_type': 'standard',
    'lora_rank': 16,
    'attention_mechanism': 'native',
    'base_model_precision': 'no_change',
    'mixed_precision': 'bf16',
    'optimizer': 'adamw_bf16',
    'max_grad_norm': 0.1,
    'gradient_checkpointing': True,
    'train_batch_size': 1,
    'seed': 42,
    'num_train_epochs': 0,
    'lr_scheduler': 'constant_with_warmup',
    'lr_warmup_steps': 40,
    # the clips are made without text guidance and always with the same instruction: nothing is left out while training
    'caption_dropout_probability': 0.0,
    # the clips are made in four steps, at the noise 1.0, 0.82, 0.60 and 0.33: the training covers all of them evenly
    'flow_use_uniform_schedule': True,
    'flow_schedule_shift': 2.0,
    'framerate': 25,
    'resolution': 608,
    'resolution_type': 'pixel',
    'vae_batch_size': 1,
    'vae_enable_slicing': True,
    'vae_enable_tiling': False,
    'offload_during_startup': True,
    'compress_disk_cache': False,
    'disable_bucket_pruning': True,
    'checkpoint_step_interval': 100,
    'checkpoints_total_limit': 3,
    'resume_from_checkpoint': 'latest',
    'validation_disable': True,
    'use_ema': False,
    'push_to_hub': False,
    'report_to': 'none',
}


def video(name, folder, pictures, repeats, share):
    return {
        'id': name,
        'type': 'local',
        'dataset_type': 'video',
        'instance_data_dir': folder,
        'caption_strategy': 'textfile',
        'metadata_backend': 'discovery',
        'crop': False,
        'resolution': 608,
        'resolution_type': 'pixel',
        'minimum_image_size': 0,
        'repeats': repeats,
        'probability': share,
        'video': {
            'num_frames': pictures,
            'min_frames': pictures,
            'is_i2v': True,
            'bucket_strategy': 'resolution_frames',
        },
        'audio': {'auto_split': True, 'sample_rate': 16000, 'channels': 1},
        'cache_dir_vae': 'cache/vae/' + name,
    }


TEXT = {
    'id': 'text',
    'type': 'local',
    'dataset_type': 'text_embeds',
    'default': True,
    'cache_dir': 'cache/text',
}
PARTS = {
    'look': (
        dict(
            BASE, learning_rate=1e-4, max_train_steps=400, validation_num_video_frames=41, peft_lora_target_modules=LOOK
        ),
        [
            video('look-a', 'datasets/look/a', 41, 2, 0.54),
            video('look-b', 'datasets/look/b', 41, 1, 0.29),
            video('look-c', 'datasets/look/c', 41, 0, 0.17),
            TEXT,
        ],
    ),
    'mouth': (
        dict(
            BASE,
            learning_rate=8e-5,
            max_train_steps=1200,
            validation_num_video_frames=49,
            peft_lora_target_modules=MOUTH,
        ),
        [video('mouth', 'datasets/mouth', 49, 0, 1.0), TEXT],
    ),
}


def main(folder):
    for n, (c, d) in PARTS.items():
        c.update(output_dir='output/' + n, data_backend_config=f'config/{n}/data.json')
        for name, data in ((f'config-{n}.json', c), (f'data-{n}.json', d)):
            with open(f'{folder}/{name}', 'w') as f:
                json.dump(data, f, indent=1)
    print('written:', folder)


if __name__ == '__main__':
    main(sys.argv[1]) if len(sys.argv) == 2 else sys.exit(__doc__)
